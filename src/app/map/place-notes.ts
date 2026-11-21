export const MAX_NOTE_NAME_LENGTH = 200;
export const MAX_NOTE_DESCRIPTION_LENGTH = 20000;
export const MAX_MAP_DESCRIPTION_LENGTH = 20000;

export interface PlaceNotes {
  name?: string;
  description?: string;
}

export function isNoteName(input: unknown): input is string {
  return typeof input === 'string' && input.length <= MAX_NOTE_NAME_LENGTH &&
    !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(input);
}

export function isNoteDescription(input: unknown): input is string {
  return typeof input === 'string' && input.length <= MAX_NOTE_DESCRIPTION_LENGTH;
}

export function normalizeNoteName(input: unknown): string | null {
  return isNoteName(input) ? input : null;
}

export function normalizeNoteDescription(input: unknown): string | null {
  return isNoteDescription(input) ? input : null;
}

export function itemNotes(item: PlaceNotes): PlaceNotes {
  const notes: PlaceNotes = {};
  if (item.name) notes.name = item.name;
  if (item.description) notes.description = item.description;
  return notes;
}

export function withItemNotes<T extends PlaceNotes>(item: T, patch: PlaceNotes): T {
  const copy = { ...item };
  for (const field of ['name', 'description'] as const) {
    if (patch[field] !== undefined) {
      if (patch[field] === '') delete copy[field];
      else copy[field] = patch[field];
    }
  }
  return copy;
}

export function notesEqual(a: PlaceNotes, b: PlaceNotes): boolean {
  return (a.name ?? '') === (b.name ?? '') && (a.description ?? '') === (b.description ?? '');
}
