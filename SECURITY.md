# Security

Margin & Marks is built to be small enough to read in one sitting: plain JavaScript, no dependencies, no build step and nothing minified. The code you review is the code that runs.

## What it can and can't do

| Capability | Status |
|---|---|
| Show on-screen messages (`show-osd`) | Requested. It confirms that a marker was saved. |
| Draw over the video (`video-overlay`) | Requested. It shows the marks and the text of your notes. It gives no access to the picture, your files or the network. |
| Network (`network-request`) | Not requested. No telemetry, analytics or update checks. IINA itself uses the network when you install a plugin from GitHub. |
| Your files and running programs (`file-system`) | Not requested. IINA refuses both without it. |
| Pop-up alerts (`show-alert`) | Not requested. |
| Video, audio and subtitle content | Never read. Media files are never modified. |

The plugin reads the path, size, duration and position of the open file, and whether it is paused. It can pause, resume and seek. When you choose a note of another video, it reads IINA's playlist to see if that video is there, and plays it. It can't add files to the playlist or open any other file.

It writes to the clipboard only when you press **Copy notes**, and never reads it.

## What it stores

Your notes and their tags; the full path, size and duration of each video that has notes; which videos you said are not the same; and the choices in the panel. When the last note of a video is deleted, so is what was kept about that video. They are stored in the two files listed in the [README](README.md#your-data). Nothing is saved until you create a marker or a note. If you close the window with unsaved text in a note, the text is saved rather than lost.

File paths never reach the pages. The panel only gets the name of a video and, in **All videos**, the name of the folder it is in. The plugin writes neither paths nor note text to IINA's log. IINA does write the address of every file you open there, if you turn logging on in **Settings → Advanced**. Check a log before you share it.

## When something can't be saved

Every change is written to both files. What happens if one of them fails:

| What fails | What you see | What happens to the notes |
|---|---|---|
| IINA rejects the change | An error, and your text stays in the editor | Nothing changes |
| Writing the preferences | Nothing, because IINA doesn't report it | The safety copy is ahead, and is used the next time IINA opens |
| Writing the safety copy | A warning that stays until a save works | The latest changes are in the preferences, if IINA could write them. With a full disk it may not have |
| Reading the preferences | The panel offers to restore from the safety copy, or to start again | Nothing is overwritten until you choose |
| Reading both | The panel explains it, and only lets you start again | What was in the preferences is set aside inside them, and a copy that can't be read goes to the Trash |

These cases are covered by automated tests with a simulated IINA. The ones that can be provoked in the real app are in [docs/testing.md](docs/testing.md).

## Design decisions worth reviewing

- **The pages block the network by themselves.** In IINA 1.5.2, `network-request` covers the plugin's script but not the web pages of its panel and overlay. Ours therefore carry a Content Security Policy that only allows local scripts and styles. It says `file:` instead of `'self'` because WebKit lets `'self'` load remote `https` scripts on a local page. A test checks this in WebKit.
- **Messages are percent-encoded.** IINA 1.5.2 places the messages a plugin sends to its pages inside a JavaScript template literal without escaping them. A note with a backtick could break the page or run as code. See `encodeMessage` in [`lib/common.js`](lib/common.js).
- **Notes are always drawn as text**, never as HTML.
- **The page over the video only draws.** It never takes clicks and sends nothing back. IINA's seek bar can only be marked through chapters, which need `file-system`, so the plugin draws its own line instead.
- **The panel can't choose a video.** It sends the id of a note or of the open editor. The plugin decides which video and time they belong to.
- **Unreadable data is never overwritten by itself.** The panel explains the problem and lets you choose. Whatever you replace is set aside, not deleted.

## Known limits

- **Notes aren't encrypted.** Anyone who can read your user folder can read them, and so can other apps you run and other IINA plugins with the `file-system` permission. Staying on your Mac isn't the same as being protected from everything on it. If that matters to you, turn on FileVault and leave private details out of your notes.
- **Backups include them.** Time Machine and similar tools copy the two files like any other.
- **IINA's plugin system is the boundary.** A flaw in IINA or WebKit could bypass what is described here.
- **IINA doesn't report failed preference writes.** The safety copy covers this case. If the copy can't be written either, the panel warns you.
- The safety copy uses the plugin's private data folder, which IINA 1.5.2 allows without a permission, although [IINA's documentation](https://docs.iina.io/pages/dev-guide) lists the whole module under `file-system`. If a later version changes that, notes will still be saved in preferences and the panel will show the same warning.
- The code hasn’t been audited by an independent party.

## Supported versions

Only the latest release gets security fixes.

## Reporting a vulnerability

Please don't open a public issue. Use **Security → Report a vulnerability** in this repository, which is private. Include the versions of Margin & Marks, IINA and macOS, and the steps to reproduce it. Leave out personal paths and notes.

This project is maintained in spare time, so an answer can take a while.
