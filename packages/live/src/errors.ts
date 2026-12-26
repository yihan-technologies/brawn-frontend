export class LiveConnectionError extends Error {
  readonly code?: number;
  override readonly cause?: unknown;

  constructor(message: string, options: { code?: number; cause?: unknown } = {}) {
    super(message);
    this.name = 'LiveConnectionError';
    this.code = options.code;
    this.cause = options.cause;
  }
}

export function errorCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'number' ? code : undefined;
}

/** Turn raw SDK/server errors into something a person can act on. */
export function liveErrorMessage(error: unknown): string {
  if (error instanceof LiveConnectionError) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);
  const lower = text.toLowerCase();
  if (code === 1052 || lower.includes('not a server admin') || lower.includes('notadmin')) {
    return 'This server does not allow this key to create a workspace. Use Connect with an existing Comuniti, or ask the server operator for access.';
  }
  if (code === 403 || lower.includes('not permitted') || lower.includes('permission')) {
    return 'This key does not have permission for that Comuniti. Check the key and Comuniti ID, and make sure a workspace admin granted your Brawn role.';
  }
  if (code === 1040 || lower.includes('not registered') || lower.includes('unregistered')) {
    return 'This signing key is not registered in that Comuniti. Use the key that belongs to your workspace account, or create a new workspace.';
  }
  if (lower.includes('failed to fetch') || lower.includes('websocket') || lower.includes('dial')) {
    return 'Could not reach the Comunitis server. Check the bootstrap addresses and network connection.';
  }
  if (lower.includes('no server peer') || lower.includes('discovery key')) {
    return 'No Comunitis server answered for those credentials. Check the addresses and client discovery key.';
  }
  if (lower.includes('link type is not deletable')) {
    return 'The installed Brawn package is too old for this action. Update it to at least 0.1.2 and try again.';
  }
  if (lower.includes('package')) {
    return `Comunitis could not install or update the Brawn package: ${text}`;
  }
  return text || 'The live Comunitis request failed.';
}
