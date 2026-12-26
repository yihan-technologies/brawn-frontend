import { ed25519 } from '@noble/curves/ed25519.js';

export interface SigningKeyPair {
  /** 64-byte Ed25519 private key: 32-byte seed followed by 32-byte public key. */
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(input: string): Uint8Array {
  const clean = input.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(clean)) {
    throw new Error('not a hexadecimal string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === 'function') return btoa(binary);
  throw new Error('base64 encoding is unavailable in this runtime');
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  if (!clean) return new Uint8Array();
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  throw new Error('base64 decoding is unavailable in this runtime');
}

function keyFromSeed(seed: Uint8Array): SigningKeyPair {
  if (seed.length !== 32) throw new Error(`Ed25519 seed must be 32 bytes, got ${seed.length}`);
  const publicKey = ed25519.getPublicKey(seed);
  const privateKey = new Uint8Array(64);
  privateKey.set(seed, 0);
  privateKey.set(publicKey, 32);
  return { privateKey, publicKey };
}

/** Generate a fresh in-memory Comunitis signing identity. */
export function generateSigningKeyPair(): SigningKeyPair {
  const { secretKey, publicKey } = ed25519.keygen();
  const privateKey = new Uint8Array(64);
  privateKey.set(secretKey, 0);
  privateKey.set(publicKey, 32);
  return { privateKey, publicKey: new Uint8Array(publicKey) };
}

/**
 * Parse a signing key pasted as base64 or hex. Accepts a 32-byte seed or a
 * 64-byte seed||public key; the public half is always re-derived.
 */
export function parseSigningKey(input: string): SigningKeyPair {
  const text = input.trim();
  if (!text) throw new Error('private key is empty');
  const cleanHex = text.replace(/^0x/i, '');
  const looksHex = /^[0-9a-f]+$/i.test(cleanHex) && (cleanHex.length === 64 || cleanHex.length === 128);
  let raw: Uint8Array;
  try {
    raw = looksHex ? hexToBytes(text) : base64ToBytes(text);
  } catch {
    throw new Error('private key must be base64 or hexadecimal');
  }
  if (raw.length === 32) return keyFromSeed(raw);
  if (raw.length === 64) return keyFromSeed(raw.slice(0, 32));
  throw new Error(`private key must be 32 or 64 bytes, got ${raw.length}`);
}

/** Parse a client PSK as base64 or 64-char hex. Empty input means no PSK. */
export function parseClientPsk(value: string | undefined): Uint8Array | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const cleanHex = text.replace(/^0x/i, '');
  const bytes = /^[0-9a-f]+$/i.test(cleanHex) && cleanHex.length === 64 ? hexToBytes(text) : base64ToBytes(text);
  if (bytes.length !== 32) throw new Error(`client PSK must be 32 bytes, got ${bytes.length}`);
  return bytes;
}

/** Serialize a keypair for an explicit user-requested recovery export. */
export function exportSigningKey(pair: SigningKeyPair): string {
  return bytesToBase64(pair.privateKey);
}
