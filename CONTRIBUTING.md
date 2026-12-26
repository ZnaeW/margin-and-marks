# Contributing

Thanks for helping. Small, focused changes are the easiest to review.

## Principles

A change should keep these true. If it can't, open an issue first so we can talk about it.

- It works offline and asks for no new permissions.
- It adds no runtime dependencies and no build step.
- Notes are never lost in silence.
- It stays useful for any kind of video, not only one subject.

## How the code is organized

| File | Role |
|---|---|
| `Info.json` | Plugin manifest: identity, entry point and permissions |
| `main.js` | Connects player, menu, pages and storage. One copy runs per window |
| `sidebar.html`, `.css`, `.js` | The panel. It draws state and reports actions, nothing else |
| `overlay.html`, `.css`, `.js` | The marks and text over the video. It only draws |
| `lib/storage.js` | Saving, the safety copy and recovery |
| `lib/library.js` | Looks at all the videos: the list, the search and moved files |
| `lib/validation.js` | Checks for panel messages and stored data |
| `lib/media.js` | Identifies the open file |
| `lib/common.js`, `lib/strings.js` | Shared with the pages: message encoding, limits, timeline math, texts |

[docs/architecture.md](docs/architecture.md) follows a note from the key press to the disk, and lists every message between the parts.

The identifier, `io.github.znaew.video-notes`, comes from the project's first name. It stays, because IINA stores each plugin's data under it: changing it would leave everyone's notes behind.

Three things about IINA that are easy to miss: `require()` only works at the top level of a file, menu items must be replaced, not edited, once they have been shown, and calls to `overlay` are ignored until its page has loaded.

### Saved format

```json
{
  "schemaVersion": 1,
  "revision": 12,
  "notes": [
    {
      "id": "nmjx2k1a-1x7f2",
      "mediaKey": "/Videos/half-guard-volume-2.mp4",
      "timestampSeconds": 1472.35,
      "title": "Underhook position",
      "description": "Check it before starting the sweep.",
      "category": "detail",
      "createdAt": "2026-12-25T10:30:00.000Z",
      "updatedAt": "2026-12-25T10:30:00.000Z"
    }
  ],
  "unreadable": []
}
```

If you change its meaning, raise `schemaVersion` and add a migration. Older versions of the plugin refuse to touch newer data.

## Get the code

```sh
git clone https://github.com/ZnaeW/margin-and-marks.git
cd margin-and-marks
```

There is nothing to install or compile. The files in the repository are the plugin.

## Try your changes in IINA

Link your copy once, then restart IINA and enable the plugin in **Settings → Plugins**:

```sh
/Applications/IINA.app/Contents/MacOS/iina-plugin link .
```

Use **Plugin → Reload All Plugins** after each change, and `iina-plugin unlink .` when you are done. Uninstall any packaged copy first, because both share the same identifier and the same notes.

## Test

You need Node.js 20 or later, `zip` and `unzip`. There are no packages to install.

```sh
node --test tests/*.test.js
```

The panel is also tested in real WebKit, on Linux. Every pull request runs both suites, and the first one on macOS too. To run the second yourself:

```sh
sudo apt-get install python3-gi python3-gi-cairo gir1.2-webkit2-4.1 xvfb
xvfb-run -a /usr/bin/python3 tests/webkit/test_panel.py
```

These tests simulate the player. If you change shortcuts, focus, events or storage, also go through the related checks in [docs/testing.md](docs/testing.md) in the real app.

## Build the package

```sh
sh scripts/package.sh
```

It writes the `.iinaplgz` file and its checksum, `SHA256SUMS.txt`, to `dist/`. [docs/releasing.md](docs/releasing.md) explains how a version is published.

## Translations

Copy the `en` block in `lib/strings.js`, use the language code as its key and translate the values. Missing texts fall back to English.

## Pull requests

- Add or update tests for what you change, and add a line to `CHANGELOG.md`.
- Never include personal paths, notes, videos or subtitles.
- By contributing, you agree that your work is released under the [MIT license](LICENSE).
