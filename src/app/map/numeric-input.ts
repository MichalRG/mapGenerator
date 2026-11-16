/**
 * The one parsing rule behind every numeric editor input (symbol scale, path width, label size
 * and letter spacing): a finite number, or a non-blank string that Number() reads as a finite
 * number. Anything else gives null, so callers keep their previous value.
 * Pure TypeScript: no DOM, Angular or Konva.
 */
export function parseNumericInput(input: unknown): number | null {
  let value: number;
  if (typeof input === 'number') value = input;
  else if (typeof input === 'string' && input.trim() !== '') value = Number(input);
  else return null;
  return Number.isFinite(value) ? value : null;
}
