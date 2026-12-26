# Testing

Four levels, kept apart on purpose. Passing one says nothing about the next: a feature counts as verified in IINA only after its row in [the third table](#3-by-hand-in-iina) has a result.

| Level | What it proves | State for 0.4.0 |
|---|---|---|
| 1. Read in IINA's source | What IINA is written to do | Done for 1.5.2 |
| 2. Automated | The plugin does its part, with a simulated player | Passing |
| 3. By hand, in IINA | It works in the real app | **Pending** |
| 4. With other people | Someone else can install it and use it | **Pending** |

## 1. Read in IINA's source

Checked against the source of IINA 1.5.2 (build 184), not run:

**Player and permissions**

- Reading the path and position, pausing, seeking, the side panel, the menu and preferences need no permission. On-screen messages need `show-osd`, and drawing over the video needs `video-overlay`.
- Seeking is exact, not to the nearest keyframe.
- Marking the seek bar needs `chapter-list`, which IINA only lets plugins change with `file-system`.
- The overlay sits below IINA's controls and lets every click through.
- IINA leaves out a menu shortcut that the user's key bindings already use, and says so in the **Plugin** menu.
- Quitting closes every window first, which is when unsaved text is stored.

**Installing and data**

- The plugin system is on by default, and an installed plugin is turned on by itself.
- **Get Plugins…** accepts `owner/repository`. It installs the package of the latest full release or, without one, the content of `main`. GitHub doesn't count previews as the latest release.
- Plugins can't open a file without `file-system`. They can read the playlist and play what is in it.
- Opening an `.iinaplgz` file with IINA installs it, like **Install Local Package…**
- Installing over an existing copy removes only the plugin's folder. Its preferences and data stay. The same goes for uninstalling.
- Updating, turning off and reloading a plugin drop it without any event, so text in an open editor can't be saved.
- The plugin's private data folder (`@data/`) works without `file-system`. Any other path is refused.

## 2. Automated

| Suite | Kind |
|---|---|
| `tests/validation.test.js`, `tests/storage.test.js`, `tests/library.test.js` | Unit |
| `tests/plugin.test.js` | Integration, with a simulated IINA (`tests/support/fake-iina.js`) |
| `tests/package.test.js` | Package, permissions and documentation |
| `tests/webkit/test_panel.py` | The real JavaScriptCore and WebKit engines, through WebKitGTK on Linux |

macOS uses the same engines in a different build, so differences are possible.

| Area | Covered |
|---|---|
| Time | Start, end, fixed while writing, never paired with another video |
| Playback | Restored after save and cancel, the user's own play and pause respected |
| Identity | Same name in different folders, accents, streams refused |
| Changing video | An open note keeps its video, undo doesn't cross videos |
| Finding | Words, accents, types, tags, file names, long lists cut short and saying so |
| Other videos | Opened from the playlist, waited for in any window, not forever |
| Moved files | Offered only with the same size and duration, never by name if those differ, moved and undone, a "no" remembered |
| Review | Order, second tries, only the notes in view |
| Storage | Restart, update, backup, damaged, missing, unreadable and newer data, failed writes, two windows |
| Marks | Position, shown and hidden with the video and the setting, idle when not needed, text shown at its moment, nearest mark clicked |
| Security | Permissions, forbidden calls, network blocked from the pages, hostile text, malformed messages, nothing private in the log |
| Panel | Keyboard, focus, names for assistive technology, contrast, light and dark, 300 to 500 px wide, thousands of notes |
| Package | Exact contents, checksum, repeatable build, works after being unpacked with IINA's own commands, no personal data |

## 3. By hand, in IINA

Use videos you don't mind testing with, and no private notes. Back up [the two files](../README.md#your-data) first if you already have notes.

Write down where you tested. This prints it:

```sh
sw_vers; uname -m; defaults read /Applications/IINA.app/Contents/Info CFBundleShortVersionString
```

| Date | Plugin | IINA | macOS | Mac |
|---|---|---|---|---|
| | 0.4.0 | | | |

Version 0.1.0 was installed in IINA 1.5.2 and used to save notes in two videos. Every row below still has to be checked with 0.4.0. **B** marks the ones that block a release.

### Install

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 1 | B | Open the `.iinaplgz` package with IINA | It asks only for on-screen messages and drawing on videos, installs and is turned on | Pending |
| 2 | B | Uninstall, then use **Get Plugins…** with `ZnaeW/margin-and-marks` | It installs the version published on GitHub | Pending |
| 3 | B | Save notes with an earlier version, then install 0.4.0 over it | IINA asks to reinstall, and the notes and settings are still there | Pending |
| 4 | | Uninstall and install again | IINA works normally without the plugin, and the notes come back with it | Pending |
| 5 | | Download the package with Safari | It arrives as one `.iinaplgz` file, not as a folder | Pending |

### Mark, write and go back

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 6 | B | Play a video and press <kbd>⌃M</kbd> with the panel closed | A message confirms the time and the video keeps playing | Pending |
| 7 | B | Press <kbd>⌃N</kbd> and type right away | The panel opens and the text goes into the title | Pending |
| 8 | B | Wait before saving the note | It has the time when you pressed the key | Pending |
| 9 | B | Save it, then cancel another one | The video plays again both times, and only the first is in the list | Pending |
| 10 | B | Click a note | The video goes to that moment | Pending |
| 11 | | Press <kbd>space</kbd> after clicking a note | The video plays or pauses once | Pending |
| 12 | | Write `<b>bold</b>`, `"quotes"`, a backtick, accents and an emoji | They appear exactly as written, in the panel and over the video | Pending |
| 13 | | Press **Copy notes** and paste in another app | All the notes of the video are there, in order, with their line breaks | Pending |

### New in 0.4.0

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 38 | B | With the panel closed, press <kbd>⌃K</kbd> and <kbd>⌃J</kbd> several times, playing and paused | Each press goes to the next or previous note, a message says which, and playback stays as it was | Pending |
| 39 | | Press <kbd>⌃K</kbd> three times quickly | It ends at the third note | Pending |
| 40 | | Let a note go by, then press <kbd>⌃J</kbd> | It goes back to that note. Pressing it again goes to the one before | Pending |
| 41 | B | Choose **3 seconds before** and press <kbd>⌃M</kbd> | The marker is 3 seconds before, and the setting is still there after restarting IINA | Pending |
| 42 | | Press <kbd>⌃K</kbd> while writing a note | The video moves, and the text and the time of the note don't change | Pending |
| 43 | B | Search for a word with other capitals or accents, then filter by a tag | Only the notes that match are left, and clearing the search brings all of them back | Pending |
| 44 | B | With two videos of the same folder, open **All videos** and click a note of the other one | That video opens at the note | Pending |
| 45 | B | Do the same with a video of another folder, and then open it from Finder | The panel says which one to open, and it goes to the note, in the same window or a new one | Pending |
| 46 | B | Open a video with notes, quit, rename it, and open it again | The panel offers its notes. **Move here** brings them, and **Undo** takes them back | Pending |
| 47 | B | Open two different videos with the same name | The panel offers nothing | Pending |
| 48 | | Choose **It’s another video** for a copy of a file, and open it again | It doesn't ask again | Pending |
| 49 | | Review three notes and miss one | It comes back at the end, and **Watch it** goes to its moment | Pending |
| 50 | | Write two tags, and start a third that exists already | It is suggested, and a click adds it | Pending |
| 51 | | Type in the search field and in the tags, including <kbd>space</kbd> and <kbd>⌃K</kbd> | Letters and spaces go into the field, and playback doesn't change except for the jump | Pending |

### Nothing gets lost

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 14 | B | Quit IINA with <kbd>⌘Q</kbd> and open the video again | All notes are there | Pending |
| 15 | B | Start a note, write something and quit | The text was saved as a note | Pending |
| 16 | B | Start a note and open another video | The note says which video it belongs to and is saved there | Pending |
| 17 | B | Open two files with the same name from different folders | Each has its own notes | Pending |
| 18 | B | Quit IINA, move the `.plist` file somewhere else and open IINA | The panel offers to restore the notes, and does | Pending |
| 19 | | Quit IINA, put a backup of both files back and open IINA | The notes are the ones in the backup | Pending |
| 20 | | Open the same video in two windows and add notes in both | No note is lost | Pending |
| 21 | | Rename a video with notes, open it, then give it back its name | No notes under the new name, all of them under the old one | Pending |
| 22 | | Compare the video's checksum before and after | Identical | Pending |

### On screen

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 23 | | Save a note with the panel closed | A mark appears at its place on the line at the bottom of the video | Pending |
| 24 | | Play through a note with text | Its text appears at the top right for a few seconds, and subtitles stay readable | Pending |
| 25 | B | Click on the video, the controls and the marks | IINA reacts as it does without the plugin | Pending |
| 26 | | Click a mark on the panel's timeline | The video goes to that note, which is highlighted in the list | Pending |
| 27 | | Turn off **Show on video** and restart IINA | The marks are gone and stay gone | Pending |
| 28 | | Switch between light and dark, and resize the panel | Everything stays readable | Pending |
| 29 | | Try a small window, full screen and each position of IINA's control bar | The marks stay at the bottom edge, below the controls, and the player can still be used | Pending |
| 30 | | Use the panel with VoiceOver | Every control is announced | Pending |

### Around the plugin

| # | | Check | Expected | 0.4.0 |
|---|---|---|---|---|
| 31 | | Give <kbd>⌃M</kbd> another use in IINA's key bindings | Yours works, and the panel says that the shortcut is taken | Pending |
| 32 | | Open a stream | The buttons are gray and the panel says why | Pending |
| 33 | | Switch to music mode and press <kbd>⌃N</kbd> | A marker is saved and nothing pauses | Pending |
| 34 | | Open a video of several hours with 100 notes or more | Playback, the list and jumping stay smooth | Pending |
| 35 | | Turn Wi-Fi off and repeat 6 to 10 | Everything works | Pending |
| 36 | | Watch IINA in Activity Monitor or a firewall, with other plugins disabled | The plugin adds no connections and no processes | Pending |
| 37 | | Load a subtitle file and enable your other plugins | Nothing changes for them or for Margin & Marks | Pending |

Number 7 deserves attention. A web page can choose which field is active, but only IINA can give the panel the keyboard. If it doesn't, the panel shows "Click a field to start typing".

## 4. With other people

Three people who haven't seen the plugin, on a Mac that already has IINA. They get the address of the repository and nothing else: "Install this and save a note in any video." Whoever watches takes the time and doesn't help.

| Person | IINA and macOS | Installed without help | Note saved without help | Time | Where they hesitated |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

The goal is three out of three, with a median of two minutes or less from opening the page to the first note. If someone gets stuck, fix the cause and try again with somebody new.
