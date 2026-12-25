# Testing

Three levels, kept apart on purpose. A feature counts as verified in IINA only after its row in the last table is checked in the real app.

## 1. Read in IINA's source

Checked against the source of IINA 1.5.2 (build 184), not run:

- Reading the path and position, pausing, seeking, the side panel, the menu and preferences need no permission. On-screen messages need `show-osd`.
- The plugin's private data folder (`@data/`) works without `file-system`. Any other path is refused.
- IINA leaves out a menu shortcut that the user's key bindings already use.
- Quitting closes every window first, which is when unsaved text is stored.
- Updating or uninstalling the plugin doesn't delete its preferences.

## 2. Automated

`node --test tests/*.test.js` runs the plugin against a simulated player (`tests/support/fake-iina.js`). `tests/webkit/test_panel.py` runs the same code in the real JavaScriptCore and WebKit engines, through WebKitGTK on Linux. macOS uses the same engines in a different build, so differences are possible.

| Area | Covered |
|---|---|
| Time | Start, end, fixed while writing, never paired with another video |
| Playback | Restored after save and cancel, the user's own play and pause respected |
| Identity | Same name in different folders, accents, streams refused |
| Changing video | An open note keeps its video |
| Storage | Restart, damaged, missing and newer data, failed writes, partly unreadable data, two windows |
| Security | Permissions, forbidden calls, network blocked from the panel, hostile text, malformed messages, nothing private in the log |
| Panel | Keyboard, focus, names for assistive technology, contrast, light and dark, 300 to 500 px wide |
| Package | Exact contents, repeatable build, no personal data |

## 3. By hand, in IINA

Use a video you don't mind testing with. Record the versions of IINA and macOS.

| # | Check | Expected | 0.1.0 |
|---|---|---|---|
| 1 | Install the package | IINA asks only for on-screen messages | Pending |
| 2 | Play a video and press <kbd>⌃M</kbd> with the panel closed | A message confirms the time and the video keeps playing | Pending |
| 3 | Press <kbd>⌃N</kbd> and type right away | The panel opens and the text goes into the title | Pending |
| 4 | Save, then cancel another one | The video plays again both times | Pending |
| 5 | Click a note | The video goes to that moment | Pending |
| 6 | Quit IINA with <kbd>⌘Q</kbd> and open the video again | All notes are there | Pending |
| 7 | Start a note, write something and quit | The text was saved as a note | Pending |
| 8 | Start a note and open another video | The note says which video it belongs to and is saved there | Pending |
| 9 | Open two files with the same name from different folders | Each has its own notes | Pending |
| 10 | Open the same video in two windows and add notes in both | No note is lost | Pending |
| 11 | Press <kbd>space</kbd> after clicking a note | The video plays or pauses once | Pending |
| 12 | Switch between light and dark, and resize the panel | Everything stays readable | Pending |
| 13 | Turn Wi-Fi off and repeat 2 to 6 | Everything works | Pending |
| 14 | Watch IINA in Activity Monitor or a firewall, with other plugins disabled | The plugin adds no connections and no processes | Pending |
| 15 | Load a subtitle file and enable your other plugins | Nothing changes for them or for Video Notes | Pending |
| 16 | Compare the video's checksum before and after | Identical | Pending |
| 17 | Install the package again, then uninstall it | Notes survive the update, and IINA works normally without the plugin | Pending |
| 18 | Use the panel with VoiceOver | Every control is announced | Pending |

Number 3 deserves attention. A web page can choose which field is active, but only IINA can give the panel the keyboard. If it doesn't, the panel shows "Click a field to start typing".
