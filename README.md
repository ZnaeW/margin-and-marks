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

> **Status: 0.4.0, in development.** What has been checked in the real app, and on which versions, is in [docs/testing.md](docs/testing.md).

## Quick start

You need IINA 1.5.2 or later, which runs on macOS 12 or later.

1. In IINA, open **Settings → Plugins** and choose **Get Plugins…**
2. Type `ZnaeW/margin-and-marks` and choose **Install**.
3. Review the two permissions, showing messages and drawing over the video, and choose **Install** again.
4. Open a video from your Mac and press <kbd>⌃M</kbd> to mark a moment, or <kbd>⌃N</kbd> to write a note.

There is nothing to build and no Terminal. If you would rather have the file, download the `.iinaplgz` package from [Releases](https://github.com/ZnaeW/margin-and-marks/releases) and open it with IINA, or choose it in **Settings → Plugins → Install Local Package…**

## What it does

- **Quick markers.** Press <kbd>⌃M</kbd> and the moment is saved. The video keeps playing.
- **Notes.** Press <kbd>⌃N</kbd> to pause and write a title, a note, and an optional type and tags. The time is the one when you pressed the key, not when you finished writing.
- **Notes you can see coming.** A thin line at the bottom of the video shows a mark for each note. When playback reaches one, its text appears for a few seconds. You can turn this off in **Options**.
- **One click back.** Click a note, or its mark on the panel's timeline, to go to that exact moment.
- **Review without the mouse.** <kbd>⌃J</kbd> and <kbd>⌃K</kbd> go to the previous and the next note, even with the panel closed.
- **Catch what you just saw.** If you tend to press late, **Options** can place new notes a few seconds before the key press.
- **Find anything.** Search by words, type or tag, in the open video or in all of them. Accents and capitals don't matter.
- **All your videos in one list.** Click a note of another video to go to it. If that video is in IINA's playlist, where IINA puts the other videos of the folder, it opens right there. If it isn't, open it yourself and it goes to the note.
- **Test yourself.** **Review** shows the title of each note and waits for you to remember the rest. What you miss comes back at the end.
- **Notes that follow a moved file.** If you move or rename a video, the panel recognizes it by its size and duration, and asks if you want its notes there.
- **Playback as you left it.** The video resumes only if the plugin paused it, and only if you want it to.
- **Notes stay with their video.** Two files with the same name in different folders have separate notes, and a note you are writing keeps its video even if the player moves on to the next one.
- **Your notes are yours.** **Copy notes** puts the notes in view on the clipboard as Markdown, ready for Obsidian, Notion or an email.
- **Private by design.** No accounts, no servers, no telemetry. It never asks IINA for access to your files or the network.

| Action | Shortcut | Also in |
|---|---|---|
| Add a marker | <kbd>⌃M</kbd> | Panel, **Plugin** menu |
| Add a note and pause | <kbd>⌃N</kbd> | Panel, **Plugin** menu |
| Go to the previous or next note | <kbd>⌃J</kbd> <kbd>⌃K</kbd> | Panel, **Plugin** menu |
| Show the panel | <kbd>⌃⇧N</kbd> | **Plugin** menu |
| Save the note | <kbd>↩</kbd> in the title, <kbd>⌘↩</kbd> anywhere | |
| Cancel the note | <kbd>esc</kbd> | |
| Move through the notes | <kbd>↑</kbd> <kbd>↓</kbd>, then <kbd>↩</kbd> to jump | |

## Update and uninstall

**Update.** Save or cancel any note you are writing, then install again the same way. IINA says that the plugin already exists and asks if you want to reinstall it. Your notes are kept. IINA doesn't announce new versions of this plugin, so check [Releases](https://github.com/ZnaeW/margin-and-marks/releases) from time to time, or choose **Watch → Custom → Releases** on GitHub.

**Uninstall.** In **Settings → Plugins**, open the **⋯** menu next to the plugin and choose **Uninstall**. IINA leaves plugin data on disk, so your notes are still there if you come back. To delete them as well, see [Your data](#your-data).

## Your data

Notes are saved in two files on your Mac, both inside `~/Library/Application Support/com.colliderli.iina/plugins`:

- `.preferences/io.github.znaew.video-notes.plist`: your notes.
- `.data/io.github.znaew.video-notes/notes-safety-copy.json`: a second copy, used if IINA loses the first.

The files are **not encrypted**. They contain your text, and the full path, size and duration of each video with notes. See [SECURITY.md](SECURITY.md) for details.

To reach them, choose **Go → Go to Folder…** in Finder and paste the path above. Two of the folders start with a dot, so press <kbd>⌘⇧.</kbd> to see them.

- **To back up**, copy both files.
- **To restore a backup**, quit IINA and replace both. If you replace only one, the most recent of the two wins.
- **To delete everything**, uninstall the plugin, quit IINA and delete both.

## Limitations

- Notes are tied to the video's path. The panel only recognizes a file that was moved or renamed if you opened it with notes in version 0.4.0 or later, and if the file itself didn't change. Otherwise, move its notes by hand from **All videos**.
- Plugins can't open a file by themselves without access to all of them, so a video that isn't in the playlist has to be opened by you.
- Only files on your Mac are supported, not streams.
- IINA doesn't let plugins mark its own seek bar without access to your files, so the marks have their own line. They can't be clicked, and IINA's controls or side panels cover them while open. The timeline in the panel can be clicked.
- Music mode has no side panel, so <kbd>⌃N</kbd> saves a marker there instead.
- Text you are writing is saved if you close the window or quit, but not if you update, turn off or reload the plugin with the note open.
- The interface is in English for now. Translations need one file: [`lib/strings.js`](lib/strings.js).

## If something doesn't work

| What happens | What to try |
|---|---|
| Nothing changed after installing | Check that Margin & Marks is turned on in **Settings → Plugins**. Then close the video and open it again. |
| The panel isn't there | Open a video and press <kbd>⌃⇧N</kbd>, or choose **Plugin → Show Notes Panel**. |
| A shortcut does nothing | Something else uses it. Your own IINA key bindings always win, and the panel tells you. Other plugins can use the same keys too. The panel's buttons and the **Plugin** menu keep working. |
| The buttons are gray | Notes need a video from your Mac. They don't work with streams or with nothing open. |
| The notes of a video are gone | The file was moved or renamed. If the panel offers its notes, choose **Move here**. If it doesn't, find the old name in **All videos**, click it and choose **Move its notes to the open video**. |
| No marks over the video | Turn on **Show on video** in the panel's **Options**, and move the pointer away so that IINA's controls hide. |
| The download became a folder | Your browser unpacked it. Install from **Get Plugins…** instead, as in the [quick start](#quick-start). |
| The panel says that your notes can't be read or are missing | Nothing has been deleted. Choose **Restore** if the panel offers it. If it doesn't, [copy the two files](#your-data) before you choose **Start with no notes**. |

Still stuck? [Open an issue](https://github.com/ZnaeW/margin-and-marks/issues/new/choose). Please leave out video paths and private notes.

## Ideas for later

Time ranges, A-B repeat, choosing your own shortcuts, and translations. None of them will come at the cost of working offline with minimal permissions.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the plugin from source, test it and build the package. To report a security problem, follow [SECURITY.md](SECURITY.md).

## Credits

Created and maintained by [ZnaeW](https://github.com/ZnaeW).

This project was created to make active learning through video more accessible. Its development was supported by AI-assisted research, implementation, documentation and testing. It is shared with the IINA community as a free and open-source contribution.

Margin & Marks is an independent project and is not affiliated with IINA.

## License

[MIT](LICENSE) © 2026 ZnaeW
