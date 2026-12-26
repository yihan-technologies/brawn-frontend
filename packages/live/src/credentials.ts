export interface LiveNetwork {
  name?: string;
  networkID?: string;
  rootComunitiID?: string;
  /** Client-facing bootstrap multiaddrs (ws/webtransport/tcp as provided). */
  addresses: string[];
  discoveryKey: string;
  /** Client PSK, base64 or hex. Undefined/empty in test networks. */
  psk?: string;
}

function splitAddresses(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value !== 'string') return [];
  return value.split(/[\n,]+/).map((v) => v.trim()).filter(Boolean);
}

function stringValue(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Parse a Comunitis network credential export (dashboard JSON) or a flat
 * credential object. The client network block is preferred; server-only
 * addresses and keys are ignored.
 */
export function parseNetworkCredential(input: string | Record<string, unknown>): LiveNetwork {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error('Network credentials are not valid JSON.');
    }
  }
  const root = asRecord(parsed);
  if (!root) throw new Error('Network credentials must be a JSON object.');
  const client = asRecord(root.client) ?? root;

  const addresses = splitAddresses(
    client.addresses ?? client.bootstrapAddresses ?? root.addresses ?? root.bootstrapAddresses,
  );
  const discoveryKey = stringValue(client.discoveryKey, root.discoveryKey);
  const psk = stringValue(client.psk, root.psk);
  const rootComunitiID = stringValue(root.rootComunitiID, root.comunitiID, root.comunitiId, client.comunitiID);
  const name = stringValue(root.name, root.networkName);
  const networkID = stringValue(root.networkID, root.networkId);

  if (addresses.length === 0) {
    throw new Error('Network credentials have no client bootstrap addresses.');
  }
  if (!discoveryKey) throw new Error('Network credentials have no client discovery key.');

  return {
    ...(name ? { name } : {}),
    ...(networkID ? { networkID } : {}),
    ...(rootComunitiID ? { rootComunitiID } : {}),
    addresses,
    discoveryKey,
    ...(psk ? { psk } : {}),
  };
}

/** Extract the server peer ID from a multiaddr ending in /p2p/<peerId>. */
export function peerIdFromMultiaddr(address: string): string | undefined {
  const match = /\/p2p\/([A-Za-z0-9]+)\s*$/.exec(address.trim());
  return match?.[1];
}

export function firstAddressPeerId(network: LiveNetwork): string | undefined {
  for (const address of network.addresses) {
    const peer = peerIdFromMultiaddr(address);
    if (peer) return peer;
  }
  return undefined;
}
