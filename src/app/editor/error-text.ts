/**
 * Turns a thrown value or an error field into short, non-empty text for an error message.
 * Never throws, also for values whose String conversion throws.
 * Pure TypeScript shared by the worker protocol and the worker client: no Angular, rxjs, Konva or DOM.
 */
export function errorText(value: unknown): string {
  try {
    if (value instanceof Error) return value.message || value.name || 'unknown error';
    return String(value) || 'unknown error';
  } catch {
    return 'unknown error';
  }
}
