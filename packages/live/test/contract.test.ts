import { describe, expect, it } from 'vitest';
import {
  BRAWN_VERSION,
  TRUSTED_PACKAGE_KEYS,
  base64ToBytes,
  bytesToBase64,
  exportSigningKey,
  generateSigningKeyPair,
  linkQuery,
  liveErrorMessage,
  parseClientPsk,
  parseNetworkCredential,
  parseSigningKey,
  peerIdFromMultiaddr,
} from '../src';

describe('network credential parsing', () => {
  it('reads the client block from a dashboard export', () => {
    const network = parseNetworkCredential(
      JSON.stringify({
        name: 'Studio network',
        networkID: 'net-1',
        rootComunitiID: 'root-cid',
        peerID: 'peer',
        server: { addresses: ['/ip4/10.0.0.1/tcp/1/ws/p2p/Server'], discoveryKey: 'server-key', psk: 'server-psk' },
        client: {
          addresses: ['/ip4/203.0.113.5/tcp/4001/ws/p2p/12D3KooWServer'],
          discoveryKey: 'COMUNITIS-CLI-demo',
          psk: 'client-psk',
        },
      }),
    );
    expect(network.name).toBe('Studio network');
    expect(network.rootComunitiID).toBe('root-cid');
    expect(network.addresses).toEqual(['/ip4/203.0.113.5/tcp/4001/ws/p2p/12D3KooWServer']);
    expect(network.discoveryKey).toBe('COMUNITIS-CLI-demo');
    expect(network.psk).toBe('client-psk');
    expect(peerIdFromMultiaddr(network.addresses[0]!)).toBe('12D3KooWServer');
  });

  it('accepts a flat credential object and newline-separated addresses', () => {
    const network = parseNetworkCredential({
      addresses: '/ip4/127.0.0.1/tcp/1/ws/p2p/A\n/ip4/127.0.0.1/tcp/2/ws/p2p/A',
      discoveryKey: 'disc',
    });
    expect(network.addresses).toHaveLength(2);
    expect(network.psk).toBeUndefined();
  });

  it('rejects credentials without addresses or a discovery key', () => {
    expect(() => parseNetworkCredential('not json')).toThrow(/valid JSON/);
    expect(() => parseNetworkCredential({ client: { discoveryKey: 'x' } })).toThrow(/bootstrap addresses/);
    expect(() => parseNetworkCredential({ client: { addresses: ['/ip4/127.0.0.1/tcp/1/ws'] } })).toThrow(/discovery key/);
  });
});

describe('signing keys and PSK parsing', () => {
  it('round-trips generated keys through base64 and hex seed forms', () => {
    const keys = generateSigningKeyPair();
    expect(keys.privateKey).toHaveLength(64);
    expect(keys.publicKey).toHaveLength(32);
    expect(Array.from(keys.privateKey.slice(32))).toEqual(Array.from(keys.publicKey));

    const encoded = exportSigningKey(keys);
    const parsed = parseSigningKey(encoded);
    expect(Array.from(parsed.privateKey)).toEqual(Array.from(keys.privateKey));
    expect(Array.from(parsed.publicKey)).toEqual(Array.from(keys.publicKey));

    const seedHex = Array.from(keys.privateKey.slice(0, 32))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const fromHex = parseSigningKey(seedHex);
    expect(Array.from(fromHex.publicKey)).toEqual(Array.from(keys.publicKey));
  });

  it('rejects malformed keys', () => {
    expect(() => parseSigningKey('')).toThrow(/empty/);
    expect(() => parseSigningKey(bytesToBase64(new Uint8Array(16)))).toThrow(/32 or 64 bytes/);
    expect(() => parseSigningKey('not base64 !!!')).toThrow();
  });

  it('parses 32-byte PSKs as base64 or hex and rejects other lengths', () => {
    const psk = new Uint8Array(32).fill(7);
    const b64 = bytesToBase64(psk);
    expect(parseClientPsk(undefined)).toBeUndefined();
    expect(Array.from(parseClientPsk(b64)!)).toEqual(Array.from(psk));
    const hex = Array.from(psk).map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(Array.from(parseClientPsk(hex)!)).toEqual(Array.from(psk));
    expect(() => parseClientPsk(bytesToBase64(new Uint8Array(8)))).toThrow(/32 bytes/);
    expect(base64ToBytes(b64)).toEqual(psk);
  });
});

describe('queries and error messages', () => {
  it('keeps graph instructions on one line and return on its own line', () => {
    const query = linkQuery('42' as never, 5000, 'to');
    const [graphLine, returnLine] = query.split('\n');
    expect(graphLine).toMatch(/^graph\(\(type=3000 id=42 save=src\), \(link=5000 dir=to to=3000 save=links\), \(type=3000 save=targets\)\)$/);
    expect(returnLine).toBe('return(map, links, targets)');
    expect(query.split('\n')).toHaveLength(2);
  });

  it('maps permission and package errors to actionable text', () => {
    expect(liveErrorMessage({ code: 1052, message: 'x' })).toMatch(/does not allow this key to create/);
    expect(liveErrorMessage({ code: 403, message: 'x' })).toMatch(/does not have permission/);
    expect(liveErrorMessage({ code: 1040, message: 'x' })).toMatch(/not registered/);
    expect(liveErrorMessage(new Error('link type is not deletable'))).toMatch(/0\.1\.2/);
  });

  it('pins the current Brawn release and package keys', () => {
    expect(BRAWN_VERSION).toBe('0.2.7');
    expect(TRUSTED_PACKAGE_KEYS['io.comunitis.brawn']).toBe('GfDUAjr3ZsjJfiP4oCReTBqd9YyrZNo7sJCK2zy7Mv2z');
    expect(TRUSTED_PACKAGE_KEYS['io.comunitis.threads']).toBe('89ekDXKckiPAfR2qPGZrVzS5Usrcb6b7AqHoHKmJr5sN');
  });
});
