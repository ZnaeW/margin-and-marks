# Changelog

This project follows [Semantic Versioning](https://semver.org) and the format of [Keep a Changelog](https://keepachangelog.com).

## [0.4.0] - Unreleased

### Added

- Go to the previous or the next note with <kbd>⌃J</kbd> and <kbd>⌃K</kbd>, the panel or the **Plugin** menu. A message says which one it is.
- **Save the time** can place new notes 2, 3, 5 or 10 seconds before the key press. It is off unless you choose it.
- Search the notes by words, type or tag.
- **All videos** lists every video with notes, searches in all of them, and goes to a note of any of them.
- **Review** shows the title of a note and waits before showing the rest. The ones you miss come back at the end.
- Your own tags, next to the type. The ones you have used are suggested.
- The panel recognizes a video that was moved or renamed by its size and duration, and offers its notes. They can also be moved by hand.

### Changed

- **Copy notes** copies the notes in view, with their tags.
- **Show on video** is now under **Options**.
- The size and duration of each video with notes are saved with them.

## [0.3.0] - Unreleased

### Added

- **Copy notes** puts all the notes of the open video on the clipboard as Markdown.

### Changed

- The project is now called Margin & Marks. Existing notes are kept.

### Fixed

- If IINA loses its settings and the safety copy is there but can't be read, the plugin now stops and asks instead of starting empty and overwriting it.
- A safety copy left over from deleted notes can no longer replace notes written later.
- The warning about the safety copy no longer says that your notes were saved: with a full disk, neither file may have been written.

## [0.2.0] - 2026-12-25

Tested privately and never released.

### Added

- Marks over the video, one for each note, and the text of a note when playback reaches it. **Show on video** turns both off.
- A timeline in the panel. Click a mark to go to its note.
- The note that playback is at is highlighted in the list.

### Changed

- The plugin now asks for `video-overlay`, to draw over the video. It gives no access to files or the network.

## [0.1.0] - 2026-12-25

First version, tested privately and never released.

### Added

- Quick markers with a shortcut, a button or the menu, without stopping the video.
- Notes with a title, text and an optional type. The time is fixed when the editor opens.
- Optional pause while writing, which restores playback as it was.
- A side panel with the notes of the open video, in light and dark mode, usable with the keyboard.
- Editing, deleting and undoing a deletion.
- Local storage with a verified safety copy and recovery when saved data can't be read.
