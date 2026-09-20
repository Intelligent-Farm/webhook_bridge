let sequence = 0;
// UI identities only; works on LAN HTTP origins where randomUUID is unavailable.
export function createLocalId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${sequence++}`;
}
