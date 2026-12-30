import { describe, expect, it } from 'vitest';
import { decodeFields } from 'comunitis-client';
import { CONTENT_TYPES, activeMessage, validateBody } from '@brawn/core';
import { encodeProtectedBodyUpdateFields, encodeProtectedThreadCreateFields } from '../src/codec';
import type { BodyCipher } from '../src/encryption';
import { parseEmailInviteContext, parseMagicInviteHash, parseOpenSignupContext } from '../src/signup';

const flip = (bytes: Uint8Array): Uint8Array => Uint8Array.from(bytes, (b) => b ^ 0xa5);

function fakeCipher(): BodyCipher {
  return {
    encrypt: async (plain) => flip(plain),
    decrypt: async (ciphertext) => flip(ciphertext),
    writeOptions: async () => ({ encryptionAssertion: 'assertion' }),
  };
}

describe('level-1 protected payload encoding', () => {
  it('writes ciphertext to Threads field 4 at encryption level 1 and never writes plaintext field 1', async () => {
    const body = validateBody(CONTENT_TYPES.channel, {
      schemaVersion: 1,
      name: 'secrets',
      topic: 'visible metadata is limited',
    });
    const fields = decodeFields(
      await encodeProtectedThreadCreateFields(CONTENT_TYPES.channel, body, fakeCipher(), { visibility: 'private' }),
    );
    const byId = Object.fromEntries(fields.map((field) => [field.fieldId, field]));
    expect(byId[1]).toBeUndefined();
    expect(byId[4]?.encryptionLevel).toBe(1);
    expect(byId[2]?.encryptionLevel).toBe(0);
    expect(new TextDecoder().decode(byId[2]?.value)).toBe(CONTENT_TYPES.channel);
    expect(new TextDecoder().decode(byId[3]?.value)).toBe('brawn.visibility=private');

    const plaintext = new TextDecoder().decode(byId[4]!.value);
    expect(plaintext).not.toContain('secrets');
    const decrypted = await fakeCipher().decrypt(byId[4]!.value);
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as { name: string };
    expect(parsed.name).toBe('secrets');
  });

  it('encodes body updates into field 4 only', async () => {
    const fields = decodeFields(
      await encodeProtectedBodyUpdateFields(CONTENT_TYPES.message, activeMessage('hello'), fakeCipher()),
    );
    expect(fields).toHaveLength(1);
    expect(fields[0]?.fieldId).toBe(4);
    expect(fields[0]?.encryptionLevel).toBe(1);
    const clear = new TextDecoder().decode(fields[0]!.value);
    expect(clear).not.toContain('hello');
  });

  it('parses the single-use token and network locator only from the URL fragment', () => {
    const network = {
      name: 'Local',
      addresses: ['/ip4/127.0.0.1/tcp/4001/ws/p2p/peer'],
      discoveryKey: 'COMUNITIS-CLI-abc',
    };
    const n = Buffer.from(JSON.stringify(network)).toString('base64url');
    const parsed = parseMagicInviteHash(`#magic=one-time-token&c=comuniti-1&k=manager-pubkey&n=${n}`);
    expect(parsed).toMatchObject({
      token: 'one-time-token',
      comunitiID: 'comuniti-1',
      managerKey: 'manager-pubkey',
    });
    expect(parsed?.network.addresses).toEqual(network.addresses);
    expect(parseMagicInviteHash('#magic=only-a-token')).toBeNull();
    expect(parseMagicInviteHash('?magic=token&c=x&k=y&n=z')).toBeNull();

    const locator = `c=comuniti-1&k=manager-pubkey&n=${n}`;
    expect(parseEmailInviteContext('?invite=email-token', `#${locator}`)).toMatchObject({
      token: 'email-token',
      comunitiID: 'comuniti-1',
    });
    expect(parseOpenSignupContext('', `#${locator}`)).toMatchObject({
      token: '',
      managerKey: 'manager-pubkey',
    });
    expect(parseOpenSignupContext('?invite=email-token', `#${locator}`)).toBeNull();
  });

  it('does not encrypt visibility or content type routing metadata', async () => {
    const fields = decodeFields(
      await encodeProtectedThreadCreateFields(
        CONTENT_TYPES.message,
        activeMessage('private body'),
        fakeCipher(),
      ),
    );
    expect(fields.map((field) => field.fieldId).sort()).toEqual([2, 4]);
  });
});
