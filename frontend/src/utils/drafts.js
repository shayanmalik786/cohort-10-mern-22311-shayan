// Changes that could not be saved stay in this browser, one copy for each user and note.
// They are offered again when the same user opens the same note.
const keyOf = (userId, noteId) => `notes_draft_${userId}_${noteId || 'new'}`;

const FIELDS = ['title', 'content', 'color', 'category'];
const isDraft = (value) => FIELDS.every((field) => typeof value?.[field] === 'string');

export function keepDraft(userId, noteId, draft) {
  if (!isDraft(draft)) return;
  try {
    localStorage.setItem(keyOf(userId, noteId), JSON.stringify(draft, FIELDS));
  } catch {
    // The browser storage is full or blocked, so there is no place for a copy
  }
}

export function readDraft(userId, noteId) {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(userId, noteId)));
    return isDraft(kept) ? kept : null; // ignores anything that this app did not write
  } catch {
    return null;
  }
}

export const forgetDraft = (userId, noteId) => localStorage.removeItem(keyOf(userId, noteId));
