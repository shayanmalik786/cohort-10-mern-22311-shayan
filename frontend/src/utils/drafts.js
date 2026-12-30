// Changes that could not be saved stay in this browser, one copy for each user and note.
// They are offered again when the same user opens the same note.
const keyOf = (userId, noteId) => `notes_draft_${userId}_${noteId || 'new'}`;

export function keepDraft(userId, noteId, draft) {
  try {
    localStorage.setItem(keyOf(userId, noteId), JSON.stringify(draft));
  } catch {
    // The browser storage is full or blocked, so there is no place for a copy
  }
}

export function readDraft(userId, noteId) {
  try {
    return JSON.parse(localStorage.getItem(keyOf(userId, noteId)));
  } catch {
    return null;
  }
}

export const forgetDraft = (userId, noteId) => localStorage.removeItem(keyOf(userId, noteId));
