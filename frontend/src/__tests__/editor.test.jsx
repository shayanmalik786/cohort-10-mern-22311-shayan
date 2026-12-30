import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { receive } from 'socket.io-client';
import { authApi, clearToken, notesApi, saveToken, TOKEN_KEY } from '../utils/api';
import { readDraft } from '../utils/drafts';
import { mockServer, note, openApp, openLoggedIn, user } from './helpers';

mockServer();

const goBack = () => userEvent.click(screen.getByRole('button', { name: 'Back to notes' }));

describe('saving', () => {
  test('creates a note once, then updates it', async () => {
    const create = jest.spyOn(notesApi, 'create').mockResolvedValue({ note });
    const update = jest.spyOn(notesApi, 'update').mockResolvedValue({ note });
    openLoggedIn('/notes/new');

    await userEvent.type(await screen.findByLabelText('Title'), 'Ideas');
    await userEvent.click(screen.getByRole('radio', { name: 'mint' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ideas', color: 'mint' }));

    await userEvent.click(screen.getByRole('button', { name: 'Bullets' }));
    await goBack();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ content: expect.stringContaining('<ul>') })
    );
  });

  test('is skipped when nothing was changed', async () => {
    const update = jest.spyOn(notesApi, 'update');
    openLoggedIn('/notes/7');

    expect(await screen.findByDisplayValue('Shopping')).toBeInTheDocument();
    expect(screen.getByText('milk')).toBeInTheDocument();
    await goBack();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  test('can be tried again when it fails', async () => {
    const create = jest
      .spyOn(notesApi, 'create')
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ note });
    openLoggedIn('/notes/new');

    await userEvent.type(await screen.findByLabelText('Category'), 'Work');
    await userEvent.click(await screen.findByText('Not saved. Try again', {}, { timeout: 2000 }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Untitled', category: 'Work' })
    );
  });

  test('also saves what is typed while a save is running', async () => {
    let finish;
    const update = jest
      .spyOn(notesApi, 'update')
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      )
      .mockResolvedValue({ note });
    openLoggedIn('/notes/7');
    const title = await screen.findByLabelText('Title');
    await userEvent.type(title, ' A');
    await goBack();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

    await userEvent.type(title, 'B');
    await act(async () => finish({ note }));

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).toHaveBeenLastCalledWith(7, expect.objectContaining({ title: 'Shopping AB' }));
  });

  test('never puts a note in the account of someone else', async () => {
    const create = jest.spyOn(notesApi, 'create').mockResolvedValue({ note });
    openLoggedIn('/notes/new');
    await userEvent.type(await screen.findByLabelText('Title'), 'Secret');

    saveToken('ali.test.token');

    expect(
      await screen.findByText('Not saved. Try again', {}, { timeout: 2000 })
    ).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  test('asks before leaving a note that could not be saved', async () => {
    jest.spyOn(notesApi, 'update').mockRejectedValue(new Error('down'));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), '!');

    await goBack();
    await userEvent.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Shopping!');

    await goBack();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Leave' }));
    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
  });
});

describe('the Save button', () => {
  test('saves the note and returns to the dashboard', async () => {
    const update = jest.spyOn(notesApi, 'update').mockResolvedValue({ note });
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), ' list');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ title: 'Shopping list' }));
  });
});

describe('the Cancel button', () => {
  const cancel = () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const discard = async () => {
    await cancel();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  };

  test('returns at once when nothing was changed', async () => {
    const update = jest.spyOn(notesApi, 'update');
    openLoggedIn('/notes/7');
    await screen.findByDisplayValue('Shopping');

    await cancel();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  test('drops changes that are not saved yet, also without a connection', async () => {
    const update = jest.spyOn(notesApi, 'update').mockRejectedValue(new Error('down'));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), '!');

    await discard();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(readDraft(user.id, 7)).toBeNull();
  });

  test('puts back the old text when the changes were already saved', async () => {
    const update = jest
      .spyOn(notesApi, 'update')
      .mockImplementation(async (id, body) => ({ note: { ...note, ...body } }));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), '!');
    await screen.findByText('Saved', {}, { timeout: 2000 });

    await discard();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith(7, expect.objectContaining({ title: 'Shopping' }));
  });

  test('removes a new note that was saved automatically', async () => {
    jest.spyOn(notesApi, 'create').mockResolvedValue({ note });
    const moveToTrash = jest.spyOn(notesApi, 'moveToTrash').mockResolvedValue(null);
    openLoggedIn('/notes/new');
    await userEvent.type(await screen.findByLabelText('Title'), 'Ideas');
    await screen.findByText('Saved', {}, { timeout: 2000 });

    await discard();

    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(moveToTrash).toHaveBeenCalledWith(7);
  });

  test('stays on the page when the old text could not be put back', async () => {
    jest
      .spyOn(notesApi, 'update')
      .mockResolvedValueOnce({ note: { ...note, title: 'Shopping!' } })
      .mockRejectedValue(new Error('down'));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), '!');
    await screen.findByText('Saved', {}, { timeout: 2000 });

    await discard();
    expect(await screen.findByRole('alert')).toHaveTextContent('down');
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

    expect(screen.getByLabelText('Title')).toHaveValue('Shopping!');
  });
});

describe('changes that could not be saved', () => {
  // Leaves the page like the browser's back button does, without asking
  const leaveWhileOffline = async () => {
    jest.spyOn(notesApi, 'update').mockRejectedValue(new Error('down'));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), ' today');
    cleanup();
    await waitFor(() => expect(readDraft(user.id, 7)).toMatchObject({ title: 'Shopping today' }));
  };

  test('are offered when the note is opened again, and saved after that', async () => {
    await leaveWhileOffline();
    notesApi.update.mockResolvedValue({ note });
    openLoggedIn('/notes/7');

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    expect(screen.getByLabelText('Title')).toHaveValue('Shopping today');
    expect(await screen.findByText('Saved', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(notesApi.update).toHaveBeenLastCalledWith(
      7,
      expect.objectContaining({ title: 'Shopping today' })
    );
    expect(readDraft(user.id, 7)).toBeNull();
  });

  test('can be left alone', async () => {
    await leaveWhileOffline();
    openLoggedIn('/notes/7');

    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));

    expect(screen.getByLabelText('Title')).toHaveValue('Shopping');
    expect(readDraft(user.id, 7)).not.toBeNull();
  });

  test('are ignored when the copy in the browser is damaged', async () => {
    localStorage.setItem(`notes_draft_${user.id}_7`, '{"title":1}');
    openLoggedIn('/notes/7');
    expect(await screen.findByDisplayValue('Shopping')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('are not shown to another user', async () => {
    await leaveWhileOffline();
    openLoggedIn('/notes/7');
    cleanup();
    saveToken('ali.test.token');
    authApi.me.mockResolvedValue({ user: { ...user, id: 2 } });
    openApp('/notes/7');

    expect(await screen.findByDisplayValue('Shopping')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('survive a login change in another tab', async () => {
    openLoggedIn('/notes/new');
    await userEvent.type(await screen.findByLabelText('Title'), 'Secret');

    clearToken();
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY })));

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(readDraft(user.id)).toMatchObject({ title: 'Secret' });
  });
});

test('puts the cursor in the title of a new note, and Enter moves on to the text', async () => {
  openLoggedIn('/notes/new');
  const title = await screen.findByLabelText('Title');
  expect(title).toHaveFocus();

  await userEvent.keyboard('Plans{Enter}');

  expect(title).toHaveValue('Plans');
  await waitFor(() => expect(screen.getByLabelText('Note content')).toHaveFocus());
});

test('shows a message for a missing note', async () => {
  notesApi.get.mockRejectedValue(new Error('Note not found'));
  openLoggedIn('/notes/99');
  expect(await screen.findByText('Note not found')).toBeInTheDocument();
});

test('prints the note, with its title as the name of the file', async () => {
  window.print = jest.fn();
  openLoggedIn('/notes/7');
  await userEvent.click(await screen.findByRole('button', { name: 'Print or save as PDF' }));
  expect(window.print).toHaveBeenCalled();
  expect(document.title).toBe('Shopping - Khayal');
});

describe('a change in another window', () => {
  const changed = { ...note, title: 'Shopping list', content: '<p>Buy bread</p>' };
  const changeElsewhere = async () => {
    notesApi.get.mockResolvedValue({ note: changed });
    await act(async () => receive('notes:changed'));
  };

  test('appears in the open note, without saving it again', async () => {
    const update = jest.spyOn(notesApi, 'update').mockResolvedValue({ note: changed });
    openLoggedIn('/notes/7');
    await screen.findByDisplayValue('Shopping');

    await changeElsewhere();

    expect(await screen.findByDisplayValue('Shopping list')).toBeInTheDocument();
    expect(screen.getByText('Buy bread')).toBeInTheDocument();
    await goBack();
    expect(await screen.findByLabelText('Search your notes')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  test('does not replace text that is not saved yet', async () => {
    jest.spyOn(notesApi, 'update').mockRejectedValue(new Error('down'));
    openLoggedIn('/notes/7');
    await userEvent.type(await screen.findByLabelText('Title'), ' today');

    await changeElsewhere();

    expect(screen.getByLabelText('Title')).toHaveValue('Shopping today');
  });

  test('is skipped when a newer version was saved here in the meantime', async () => {
    const edited = { ...note, title: 'Shopping now' };
    const update = jest.spyOn(notesApi, 'update').mockResolvedValue({ note: edited });
    openLoggedIn('/notes/7');
    const title = await screen.findByLabelText('Title');
    let answer;
    notesApi.get.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await act(async () => receive('notes:changed'));

    await userEvent.type(title, ' now');
    await waitFor(() => expect(update).toHaveBeenCalled(), { timeout: 2000 });
    await screen.findByText('Saved');
    await act(async () => answer({ note: changed }));

    expect(title).toHaveValue('Shopping now');
  });

  test('appears in the list of notes', async () => {
    openLoggedIn();
    await screen.findByText('Shopping');
    notesApi.list.mockResolvedValue({ notes: [changed], total: 1, totalPages: 1 });

    await act(async () => receive('notes:changed'));

    expect(await screen.findByText('Shopping list')).toBeInTheDocument();
  });
});

describe('voice typing', () => {
  let recognition;

  beforeEach(() => {
    window.SpeechRecognition = class {
      constructor() {
        recognition = this;
        this.start = jest.fn();
        this.abort = jest.fn();
        this.stop = () => this.onend();
      }
    };
  });

  afterEach(() => {
    delete window.SpeechRecognition;
  });

  const hear = (transcript, isFinal) =>
    act(async () =>
      recognition.onresult({
        resultIndex: 0,
        results: [Object.assign([{ transcript }], { isFinal })],
      })
    );

  test('adds spoken words to the note', async () => {
    openLoggedIn('/notes/new');
    await userEvent.click(await screen.findByRole('button', { name: /language: English/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Voice typing' }));
    expect(recognition.lang).toBe('ur-PK');
    expect(screen.getByText('Listening...')).toBeInTheDocument();

    await hear('call', false);
    expect(screen.getByText('call')).toBeInTheDocument();
    await hear('call Ali', true);
    await hear('at nine', true);
    expect(screen.getByLabelText('Note content')).toHaveTextContent('call Ali at nine');

    await userEvent.click(screen.getByRole('button', { name: 'Voice typing' }));
    expect(screen.queryByText('Listening...')).not.toBeInTheDocument();
  });

  test('explains why the microphone does not work', async () => {
    openLoggedIn('/notes/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Voice typing' }));

    await act(async () => {
      recognition.onerror({ error: 'not-allowed' });
      recognition.onend();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Allow the microphone');
  });
});

test('hides voice typing in browsers without it', async () => {
  openLoggedIn('/notes/new');
  await screen.findByLabelText('Title');
  expect(screen.queryByRole('button', { name: 'Voice typing' })).not.toBeInTheDocument();
});
