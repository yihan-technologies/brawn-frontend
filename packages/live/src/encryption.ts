import { KeyManagerClient, type ComunitisClient } from 'comunitis-client';
import { bytesToBase64 } from './keys';

/**
 * Symmetric operations for Threads field 4 (protectedBody). Implementations
 * may encrypt locally with a key-manager-issued key or delegate to a
 * service-mode key manager; Brawn core only sees plaintext JSON bytes.
 */
export interface BodyCipher {
  encrypt(plain: Uint8Array): Promise<Uint8Array>;
  decrypt(ciphertext: Uint8Array): Promise<Uint8Array>;
  /** Request options carrying the short-lived key-manager assertion for writes. */
  writeOptions(): Promise<{ encryptionAssertion?: string }>;
}

const FIELD_KEY_CACHE_LIMIT = 1000;

/**
 * Production cipher backed by Comunitis's key-manager client. The client
 * already implements both modes: `service` sends encrypt/decrypt RPCs without
 * releasing keys, while `key` fetches versioned AES-256-GCM keys and performs
 * WebCrypto locally. Neither mode stores keys in localStorage.
 */
export class KeyManagerBodyCipher implements BodyCipher {
  private readonly plaintextCache = new Map<string, Uint8Array>();
  private assertion: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly manager: KeyManagerClient,
    private readonly level = 1,
  ) {}

  async encrypt(plain: Uint8Array): Promise<Uint8Array> {
    return this.manager.encryptField(this.level, plain);
  }

  async decrypt(ciphertext: Uint8Array): Promise<Uint8Array> {
    const cacheKey = `${this.level}:${bytesToBase64(ciphertext)}`;
    const cached = this.plaintextCache.get(cacheKey);
    if (cached) return cached;
    const plain = await this.manager.decryptField(this.level, ciphertext);
    if (this.plaintextCache.size >= FIELD_KEY_CACHE_LIMIT) this.plaintextCache.clear();
    this.plaintextCache.set(cacheKey, plain);
    return plain;
  }

  async writeOptions(): Promise<{ encryptionAssertion?: string }> {
    const now = Date.now();
    if (this.assertion && this.assertion.expiresAt > now) {
      return { encryptionAssertion: this.assertion.value };
    }
    const value = await this.manager.getAssertion(this.level);
    // Key-manager assertions live for one hour; refresh with a safety margin.
    this.assertion = { value, expiresAt: now + 50 * 60_000 };
    return { encryptionAssertion: value };
  }

  clear(): void {
    this.plaintextCache.clear();
    this.assertion = null;
  }
}

/**
 * Detect a fully configured level-1 protected payload: a level-1 key manager
 * plus native field encryption on Threads (type 3000, field 4). Returns
 * undefined for older workspaces that still store plaintext in field 1.
 */
export async function detectLevel1BodyCipher(
  client: ComunitisClient,
  comunitiID: string,
): Promise<KeyManagerBodyCipher | undefined> {
  const snap = await client.getStructure(comunitiID, true);
  const structure = snap?.structure as
    | {
        keyManagers?: Array<{ key?: string; level?: number }>;
        objects?: Array<{
          typeID?: number;
          fields?: Array<{ fieldID?: number; encryptionLevel?: number }>;
        }>;
      }
    | undefined;
  if (!structure) return undefined;
  const manager = (structure.keyManagers ?? []).find((item) => Number(item.level) === 1);
  if (!manager?.key) return undefined;
  const thread = (structure.objects ?? []).find((item) => Number(item.typeID) === 3000);
  const protectedField = (thread?.fields ?? []).find((field) => Number(field.fieldID) === 4);
  if (!protectedField || Number(protectedField.encryptionLevel ?? 0) < 1) return undefined;
  const km = await new KeyManagerClient(client, comunitiID).init();
  return new KeyManagerBodyCipher(km, 1);
}
