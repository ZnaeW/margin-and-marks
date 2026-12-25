# Architecture

Three programs that don't share memory, each with one job:

```text
                       IINA and mpv
                            │  path, time, pause, seek, menu, window events
                            ▼
  sidebar.js  ◀──state───  main.js  ───state──▶  overlay.js
  the panel   ───actions─▶  decides              marks over the video
                            │
                            ▼
                       lib/storage.js  ──▶  preferences + safety copy
```

- **`main.js`** runs in IINA's JavaScript engine, one copy per player window. It is the only part that knows which file is open, and the only one that talks to the player and to the storage.
- **`sidebar.js`** and **`overlay.js`** run in web views. They draw the last state they received. They don't know any path, and don't decide anything about a note. `review.js` is the part of the panel that asks what you remember. It works with the notes in view and saves nothing.

## From a key press to the disk

1. <kbd>⌃N</kbd> calls `addNoteAndPause()` through the menu item that IINA keeps.
2. `captureMoment()` reads the path and the time from mpv as a pair, and reads the path again to be sure that the video didn't change in between.
3. `openEditor()` fixes that video and that time. Nothing that happens later in the player changes them.
4. The panel receives the state, shows the editor and sends what is typed, so that the text survives if the window closes.
5. On **Save**, `readFields()` checks the text again. The panel sends the number of the editor it is answering, and an old number is ignored.
6. `storage.add()` adds the size and duration of the video, writes the whole library to the preferences, reads it back, and then does the same with the safety copy.
7. `sendState()` sends the new state to both pages.

## Messages

Each one is a single percent-encoded JSON string. See `encodeMessage` in [`lib/common.js`](../lib/common.js) for the reason. Whatever isn't well formed is ignored.

**To the pages**

| Name | To | Content |
|---|---|---|
| `state` | Panel | Everything it draws: file name, time, duration, notes, open editor, notice, problems, shortcuts and settings. `moved` is there when another path has notes that seem to be of this video, and `library` while the panel shows all the videos |
| `state` | Overlay | `{ duration, seconds, notes }` |
| `position` | Both | The time in seconds, or `null`. Sent twice per second while playing and visible |

**From the panel**

| Name | Content | What `main.js` does |
|---|---|---|
| `ready`, `visible` | nothing, true or false | Sends the state, starts or stops the clock |
| `marker`, `note` | nothing | Same as the shortcuts |
| `edit`, `delete`, `jump` | id of a note | Checks that it exists and, to jump, that it belongs to the open video |
| `step` | 1 or -1 | Goes to the next or the previous note |
| `mark-earlier` | 0, 2, 3, 5 or 10 | Saves the setting |
| `go` | id of a note | Goes to it in any video: the open one, one in the playlist, or one that the user has to open |
| `library` | `{ text, filter }`, or nothing | Searches all the videos, or stops showing them |
| `library-video` | id of any note of a video | Shows or hides the notes of that video |
| `bring`, `decline` | id of any note of a video | Moves the notes of that video to the open one, or remembers that they are different |
| `typing`, `save` | `{ token, title, description, category, tags }`, with `typed` or `resume` | Checks the token and the text |
| `cancel` | `{ token, resume }` | Closes the editor |
| `undo` | nothing | Takes back the last deletion or move |
| `dismiss` | number of the notice | Removes it, if it is still the same one |
| `show-on-video` | true or false | Saves the setting |
| `toggle-playback` | nothing | Plays or pauses |
| `repair` | `"restore"` or `"fresh"` | Solves a problem with the saved data, as the user chose |

The overlay sends nothing.

## Storage

The library is one JSON string with a revision number that goes up with every save. When it opens, [`lib/storage.js`](../lib/storage.js) compares the preferences with the safety copy:

| Preferences | Safety copy | Result |
|---|---|---|
| Good | Same or older revision | Uses the preferences |
| Good | Newer revision | A write was lost, so it uses the copy and saves it |
| Empty | Has notes | Stops and offers to restore them |
| Empty | None, or without notes | Starts with no notes |
| Damaged | Any | Stops and offers to restore, if there is something to restore |
| Empty | Damaged or unreadable | Stops and offers to start again |
| Either one written by a newer version | | Stops and asks to update the plugin |

While it is stopped, nothing can be saved. Windows share the preferences, so each read compares them with what it had, and picks up what another window saved.

## Recognizing a moved file

A plugin can't check whether a file still exists without access to all of them. So nothing is assumed about the old path. When a video opens, `findMoved()` in [`lib/library.js`](../lib/library.js) looks for notes under other paths:

| Size and duration | Name | Result |
|---|---|---|
| Both match | Any | Offers the notes as the same file |
| Any of them differs | Any | Another video, even with the same name |
| Not known, for notes from before 0.4.0 | The same, and the open video has no notes | Asks if it is the same |

Notes only move when the user says so, and it can be undone. A "no" is saved.

The size, duration and tags were added without changing the version of the format. Versions before 0.4.0 can read the notes, and only lose the size and duration when they save.

## Clean-up

There is one timer, the clock, and it stops by itself when nothing is playing or visible. IINA discards the listeners, timers and pages of a plugin when it unloads it.
