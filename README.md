# Margin & Marks

**Video notes for IINA.** Mark moments and write notes while you watch, then jump back to them days later.

Margin & Marks adds a small panel to [IINA](https://iina.io), the media player for macOS. It is made for anyone who learns from video: lectures, seminars, tutorials, conferences, language practice or training footage.

<p>
  <img src="docs/images/panel-light.png" width="300" alt="The panel in light mode: five notes listed by time, each with a title and a type">
  <img src="docs/images/panel-dark.png" width="300" alt="The panel in dark mode with the editor open: title, note, type and a resume playback option">
</p>
<p>
  <img src="docs/images/on-video.png" width="612" alt="Over the video: a thin line at the bottom edge with one mark for each note, and the text of the current note at the top right">
</p>

*The panel, and what is drawn over the video, as rendered by the test suite in WebKit, the engine IINA uses for plugin pages.*

> **Status: 0.3.0, early preview.** There is no packaged release yet. The automated tests pass, and the checks that need the real app are listed in [docs/testing.md](docs/testing.md).

## What it does

- **Quick markers.** Press <kbd>⌃M</kbd> and the moment is saved. The video keeps playing.
- **Notes.** Press <kbd>⌃N</kbd> to pause and write a title, a note and an optional type. The time is the one when you pressed the key, not when you finished writing.
- **Notes you can see coming.** A thin line at the bottom of the video shows a mark for each note. When playback reaches one, its text appears for a few seconds. You can turn this off with **Show on video**.
- **One click back.** Click a note, or its mark on the panel's timeline, to go to that exact moment.
- **Playback as you left it.** The video resumes only if the plugin paused it, and only if you want it to.
- **Notes stay with their video.** Two files with the same name in different folders have separate notes, and a note you are writing keeps its video even if the player moves on to the next one.
- **Your notes are yours.** **Copy notes** puts all the notes of a video on the clipboard as Markdown, ready for Obsidian, Notion or an email.
- **Works offline.** No accounts, no servers, no telemetry.

## Install

You need IINA 1.5.2 or later.

1. [Build the package](CONTRIBUTING.md#build-the-package). Once there is a release, you will be able to download `margin-and-marks-<version>.iinaplgz` instead.
2. In IINA, open **Settings → Plugins → Install Local Package…** and choose the file.
3. Review the two permissions it asks for (showing messages and drawing over the video) and choose **Install**.

To check the download, compare its SHA-256 with the published one:

```sh
shasum -a 256 margin-and-marks-*.iinaplgz
```

**Update:** install the new package the same way. Your notes are kept.

**Uninstall:** remove it in **Settings → Plugins**. IINA leaves plugin data on disk, so your notes are still there if you come back. To delete them as well, see [Your data](#your-data).

## Use

| Action | Shortcut | Also in |
|---|---|---|
| Add a marker | <kbd>⌃M</kbd> | Panel, **Plugin** menu |
| Add a note and pause | <kbd>⌃N</kbd> | Panel, **Plugin** menu |
| Show the panel | <kbd>⌃⇧N</kbd> | **Plugin** menu |
| Save the note | <kbd>↩</kbd> in the title, <kbd>⌘↩</kbd> anywhere | |
| Cancel the note | <kbd>esc</kbd> | |
| Move through the notes | <kbd>↑</kbd> <kbd>↓</kbd>, then <kbd>↩</kbd> to jump | |

If one of these shortcuts is already in your IINA key bindings, yours wins and the panel tells you.

## Your data

Notes are saved in two files on your Mac, both inside `~/Library/Application Support/com.colliderli.iina/plugins`:

- `.preferences/io.github.znaew.video-notes.plist`: your notes.
- `.data/io.github.znaew.video-notes/notes-safety-copy.json`: a second copy, used if IINA loses the first.

**To back up**, copy both files. **To restore a backup**, quit IINA and replace both. **To delete everything**, uninstall the plugin, quit IINA and delete both.

The files are **not encrypted**. They contain your text and the full path of each video. See [SECURITY.md](SECURITY.md) for details.

## Limitations

- Notes are tied to the video's path. If you move or rename a file, its notes stay under the old path. Moving it back brings them back.
- Only files on your Mac are supported, not streams.
- IINA doesn't let plugins mark its own seek bar without access to your files, so the marks have their own line. They can't be clicked, and IINA's controls or side panels cover them while open. The timeline in the panel can be clicked.
- Music mode has no side panel, so <kbd>⌃N</kbd> saves a marker there instead.
- The interface is in English for now. Translations need one file: [`lib/strings.js`](lib/strings.js).

## Ideas for later

Time ranges, A-B repeat, search and filters, custom tags, linking notes to a moved file, a library across videos, and translations. None of them will come at the cost of working offline with minimal permissions.

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, follow [SECURITY.md](SECURITY.md).

## Credits

Created and maintained by [ZnaeW](https://github.com/ZnaeW).

This project was created to make active learning through video more accessible. Its development was supported by AI-assisted research, implementation, documentation and testing. It is shared with the IINA community as a free and open-source contribution.

Margin & Marks is an independent project and is not affiliated with IINA.

## License

[MIT](LICENSE) © 2026 ZnaeW
