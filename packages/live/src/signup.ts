import { KeyManagerSignup, prepareAccountCreate } from 'comunitis-client';
import { base64UrlDecode } from './access';
import { parseNetworkCredential, type LiveNetwork } from './credentials';
import { LiveConnectionError, liveErrorMessage } from './errors';
import { createNetworkClient } from './install';
import { bytesToBase64, generateSigningKeyPair, type SigningKeyPair } from './keys';

export interface MagicInviteContext {
  token: string;
  comunitiID: string;
  managerKey: string;
  network: LiveNetwork;
}

export interface MagicInvitePreview {
  valid: boolean;
  community?: string;
  scope?: string;
  expiresAt: number;
}

export interface RedeemMagicResult {
  accountId: string;
  signingKeyId: string;
  username: string;
  signingKey: SigningKeyPair;
  accountKey: SigningKeyPair;
  recoveryBundle: string;
}

/**
 * Read the bearer token and public network locator from a Brawn magic-link
 * fragment. Everything is in location.hash, so it never reaches the web server.
 */
export function parseMagicInviteHash(hash: string): MagicInviteContext | null {
  const raw = hash.replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw.includes('=') ? raw : '');
  const token = params.get('magic') ?? params.get('token') ?? '';
  const comunitiID = params.get('c') ?? '';
  const managerKey = params.get('k') ?? '';
  const encodedNetwork = params.get('n') ?? '';
  if (!token || !comunitiID || !managerKey || !encodedNetwork) return null;
  try {
    const network = parseNetworkCredential(base64UrlDecode(encodedNetwork));
    return { token, comunitiID, managerKey, network };
  } catch {
    return null;
  }
}

/** Read the network locator fragment for a workspace's open email-signup link. */
export function parseOpenSignupContext(search: string, hash: string): MagicInviteContext | null {
  if (new URLSearchParams(search).get('invite')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (params.get('magic') || params.get('token')) return null;
  const comunitiID = params.get('c') ?? '';
  const managerKey = params.get('k') ?? '';
  const encodedNetwork = params.get('n') ?? '';
  if (!comunitiID || !managerKey || !encodedNetwork) return null;
  try {
    return {
      token: '',
      comunitiID,
      managerKey,
      network: parseNetworkCredential(base64UrlDecode(encodedNetwork)),
    };
  } catch {
    return null;
  }
}

/** Read the network locator fragment plus `?invite=` from an email invitation URL. */
export function parseEmailInviteContext(search: string, hash: string): MagicInviteContext | null {
  const invite = new URLSearchParams(search).get('invite') ?? '';
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const comunitiID = params.get('c') ?? '';
  const managerKey = params.get('k') ?? '';
  const encodedNetwork = params.get('n') ?? '';
  if (!invite || !comunitiID || !managerKey || !encodedNetwork) return null;
  try {
    return {
      token: invite,
      comunitiID,
      managerKey,
      network: parseNetworkCredential(base64UrlDecode(encodedNetwork)),
    };
  } catch {
    return null;
  }
}

export interface EmailCaptchaInput {
  token?: string;
  id?: string;
  answer?: string;
}

/**
 * Stateful email-invitation signup. The transient client and generated keys
 * stay in memory between sending the code and completing account creation.
 */
export class EmailInviteSession {
  private closed = false;
  private invitedEmailValue: string;

  private constructor(
    private readonly context: MagicInviteContext,
    private readonly client: ReturnType<typeof createNetworkClient>,
    private readonly signup: KeyManagerSignup,
    private readonly signingKey: SigningKeyPair,
    private readonly accountKey: SigningKeyPair,
    readonly status: Awaited<ReturnType<KeyManagerSignup['status']>>,
    invitedEmail: string,
    readonly community: string,
  ) {
    this.invitedEmailValue = invitedEmail;
  }

  get invitedEmail(): string {
    return this.invitedEmailValue;
  }

  /** Open direct (non-invited) email signup on a workspace that enables it. */
  static async openDirect(context: MagicInviteContext): Promise<EmailInviteSession> {
    const signingKey = generateSigningKeyPair();
    const accountKey = generateSigningKeyPair();
    const client = createNetworkClient(context.network, signingKey, context.comunitiID);
    try {
      await client.connect();
      const signup = new KeyManagerSignup(client, context.comunitiID, context.managerKey);
      const status = await signup.status();
      if (!status.enabled || !status.email) {
        throw new LiveConnectionError('Open email signup is disabled for this workspace.');
      }
      return new EmailInviteSession(context, client, signup, signingKey, accountKey, status, '', 'this Comuniti');
    } catch (error) {
      await client.disconnect().catch(() => undefined);
      if (error instanceof LiveConnectionError) throw error;
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error });
    }
  }

  static async open(context: MagicInviteContext): Promise<EmailInviteSession> {
    const signingKey = generateSigningKeyPair();
    const accountKey = generateSigningKeyPair();
    const client = createNetworkClient(context.network, signingKey, context.comunitiID);
    try {
      await client.connect();
      const signup = new KeyManagerSignup(client, context.comunitiID, context.managerKey);
      const [status, preview] = await Promise.all([
        signup.status(),
        signup.invitePreview(context.token),
      ]);
      if (!preview.valid || !preview.email_allowed) {
        throw new LiveConnectionError('This email invitation expired, was revoked, or has already been used.');
      }
      if (!status.invite_enabled) {
        throw new LiveConnectionError('Email invitations are disabled for this workspace.');
      }
      return new EmailInviteSession(context, client, signup, signingKey, accountKey, status, preview.email, preview.email.split('@')[1] ?? 'Comunitis');
    } catch (error) {
      await client.disconnect().catch(() => undefined);
      if (error instanceof LiveConnectionError) throw error;
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error });
    }
  }

  async captcha(kind: 'text' | 'image' = 'text'): Promise<{ id: string; text?: string; image?: string }> {
    const value = await this.signup.captcha(kind);
    return {
      id: value.id,
      ...(value.text ? { text: value.text } : {}),
      ...(value.image_png ? { image: value.image_png } : {}),
    };
  }

  async sendCode(captcha: EmailCaptchaInput): Promise<void> {
    await this.signup.emailStart(this.invitedEmail, captcha, this.context.token);
  }

  /** Direct email signup: verify an email the user chooses, no invitation token. */
  async sendDirectCode(email: string, captcha: EmailCaptchaInput): Promise<void> {
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      throw new LiveConnectionError('Enter a valid email address.');
    }
    await this.signup.emailStart(clean, captcha);
    this.invitedEmailValue = clean;
  }

  async verifyAndCreate(code: string, username: string): Promise<RedeemMagicResult> {
    const clean = username.trim();
    if (!/^[A-Za-z0-9]{1,30}$/.test(clean)) {
      throw new LiveConnectionError('Username must be 1–30 letters or digits.');
    }
    if (!this.status.salt_public) throw new LiveConnectionError('The Comuniti salt is unavailable.');
    try {
      const ticket = this.context.token
        ? await this.signup.emailVerify(this.invitedEmail, code.trim(), this.context.token)
        : await this.signup.emailVerify(this.invitedEmail, code.trim());
      const prepared = await prepareAccountCreate(
        this.context.comunitiID,
        { saltPublic: this.status.salt_public, saltPrivate: '' },
        {
          username: clean,
          accountKeyPriv: this.accountKey.privateKey,
          accountKeyPub: this.accountKey.publicKey,
          signingKeyPub: this.signingKey.publicKey,
        },
      );
      const result = await this.signup.complete({ ticket, username: clean, ...prepared });
      const recoveryBundle = JSON.stringify(
        {
          type: 'brawn-account-signup',
          version: 1,
          comunitiID: this.context.comunitiID,
          managerKey: this.context.managerKey,
          network: this.context.network,
          email: this.invitedEmail,
          accountId: result.accountId.toString(),
          signingKeyId: result.signingKeyId.toString(),
          signingKey: {
            publicKey: bytesToBase64(this.signingKey.publicKey),
            privateKey: bytesToBase64(this.signingKey.privateKey),
          },
          accountKey: {
            publicKey: bytesToBase64(this.accountKey.publicKey),
            privateKey: bytesToBase64(this.accountKey.privateKey),
          },
          note: 'Contains private keys. Store it like a password. Workspace membership is granted separately.',
        },
        null,
        2,
      );
      return {
        accountId: result.accountId.toString(),
        signingKeyId: result.signingKeyId.toString(),
        username: clean,
        signingKey: this.signingKey,
        accountKey: this.accountKey,
        recoveryBundle,
      };
    } catch (error) {
      if (error instanceof LiveConnectionError) throw error;
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error });
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.client.disconnect().catch(() => undefined);
  }
}

/** Connect transiently to preview a magic invitation. */
export async function previewMagicInvite(context: MagicInviteContext): Promise<MagicInvitePreview> {
  const temporary = generateSigningKeyPair();
  const client = createNetworkClient(context.network, temporary, context.comunitiID);
  try {
    await client.connect();
    const signup = new KeyManagerSignup(client, context.comunitiID, context.managerKey);
    const preview = await signup.keyInvitePreview(context.token);
    return {
      valid: preview.valid,
      ...(preview.community ? { community: preview.community } : {}),
      ...(preview.scope ? { scope: preview.scope } : {}),
      expiresAt: preview.expires_at,
    };
  } catch (error) {
    throw new LiveConnectionError(liveErrorMessage(error), { cause: error });
  } finally {
    await client.disconnect().catch(() => undefined);
  }
}

/**
 * Redeem a public-key magic invitation. The browser generates both keypairs;
 * only public keys and possession proofs leave it. The key manager claims the
 * link for the request signer, verifies the account-key proof, creates the
 * account, and consumes the link atomically.
 */
export async function redeemMagicInvite(
  context: MagicInviteContext,
  username: string,
): Promise<RedeemMagicResult> {
  const cleanUsername = username.trim();
  if (!/^[A-Za-z0-9]{1,30}$/.test(cleanUsername)) {
    throw new LiveConnectionError('Username must be 1–30 letters or digits.');
  }
  const signingKey = generateSigningKeyPair();
  const accountKey = generateSigningKeyPair();
  const client = createNetworkClient(context.network, signingKey, context.comunitiID);
  try {
    await client.connect();
    const signup = new KeyManagerSignup(client, context.comunitiID, context.managerKey);
    const status = await signup.status();
    if (!status.invite_key && !status.invite_enabled) {
      throw new LiveConnectionError('Public-key invitations are disabled for this workspace.');
    }
    if (!status.salt_public) throw new LiveConnectionError('The Comuniti salt is unavailable.');
    if (!(await signup.usernameAvailable(cleanUsername))) {
      throw new LiveConnectionError('That username is already taken.');
    }
    const started = await signup.keyStart(context.token);
    const prepared = await prepareAccountCreate(
      context.comunitiID,
      { saltPublic: status.salt_public, saltPrivate: '' },
      {
        username: cleanUsername,
        accountKeyPriv: accountKey.privateKey,
        accountKeyPub: accountKey.publicKey,
        signingKeyPub: signingKey.publicKey,
      },
    );
    const result = await signup.complete({
      ticket: started.ticket,
      username: cleanUsername,
      ...prepared,
    });
    const recoveryBundle = JSON.stringify(
      {
        type: 'brawn-account-signup',
        version: 1,
        comunitiID: context.comunitiID,
        managerKey: context.managerKey,
        network: context.network,
        accountId: result.accountId.toString(),
        signingKeyId: result.signingKeyId.toString(),
        signingKey: {
          publicKey: bytesToBase64(signingKey.publicKey),
          privateKey: bytesToBase64(signingKey.privateKey),
        },
        accountKey: {
          publicKey: bytesToBase64(accountKey.publicKey),
          privateKey: bytesToBase64(accountKey.privateKey),
        },
        note: 'Contains private keys. Store it like a password. Workspace membership is granted separately.',
      },
      null,
      2,
    );
    return {
      accountId: result.accountId.toString(),
      signingKeyId: result.signingKeyId.toString(),
      username: cleanUsername,
      signingKey,
      accountKey,
      recoveryBundle,
    };
  } catch (error) {
    if (error instanceof LiveConnectionError) throw error;
    throw new LiveConnectionError(liveErrorMessage(error), { cause: error });
  } finally {
    await client.disconnect().catch(() => undefined);
  }
}
