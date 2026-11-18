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

/**
 * The reason part of a user-facing 'Could not …: <reason>' message: the error message (or the String
 * conversion of a non-Error value), with blank text becoming 'unknown error'. Never throws. Shared by the
 * Toolbar's file and PNG messages and the Export dialog, so both format the same error the same way.
 */
export function messageReason(e: unknown): string {
  let text: string;
  try {
    text = e instanceof Error ? e.message : String(e);
  } catch {
    text = '';
  }
  return text.trim() === '' ? 'unknown error' : text;
}

/** Adds a final '.' unless the text already ends with '.', '!' or '?'. */
export function messageSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}
