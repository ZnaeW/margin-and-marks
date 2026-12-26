# Releasing

`main` is what people get. While there is no full release, IINA installs the plugin straight from this branch, so only merge what you would hand to someone.

## Before the first release

- [ ] Every row marked as a blocker in [testing.md](testing.md) has passed in the real app, and the rest have a result.
- [ ] Three people who didn't work on the plugin have installed it and saved a note without help.
- [ ] The images in the README are screenshots taken in IINA, with a neutral video. The note below them is gone.
- [ ] `git log` shows only the author's public identity, and no commit contains private data.
- [ ] On GitHub, private vulnerability reporting is enabled in **Settings → Security**. `SECURITY.md` and the issue forms send people there.
- [ ] The decision about [updates from inside IINA](#updates-from-inside-iina) is made.

## Each version

1. Update `version` in `Info.json`, add the date to its section in `CHANGELOG.md`, and write `docs/releases/v<version>.md`, with the versions of IINA and macOS that were really tested.
2. Run both test suites and the manual checks for what changed.
3. Run `sh scripts/check-release.sh v<version>`. It fails while the versions disagree or something is still marked as pending.
4. Merge into `main`, then tag that commit and push the tag:

   ```sh
   git tag -a v0.3.0 -m "Margin & Marks 0.3.0"
   git push origin v0.3.0
   ```

5. The [release workflow](../.github/workflows/release.yml) runs every test, builds the package and its checksum, and leaves a **draft**. Nobody else can see it.
6. Download the package from the draft, open it with IINA and check that it works.
7. Publish the draft.

If the workflow isn't available, `sh scripts/package.sh` leaves the same two files in `dist/`: `margin-and-marks-<version>.iinaplgz` and `SHA256SUMS.txt`. Attach both by hand.

## Preview or full release

The workflow marks releases as previews. That has an effect inside IINA 1.5.2, where **Get Plugins…** asks GitHub for the latest release, and GitHub leaves previews out:

| On GitHub | What IINA installs |
|---|---|
| No release, or only previews | The current content of `main` |
| A full release with an `.iinaplgz` file | That file |

Both work, because the repository has the layout of a plugin. When a version stops being a preview, untick **Set as a pre-release** in its page.

## Updates from inside IINA

IINA offers updates to plugins that declare `ghRepo` and `ghVersion` in `Info.json`. They are left out for now, so people have to check for new versions themselves. Anyone who installs a version without them will never be told about the next one, so it is better to decide before the first release.

- `ghRepo` is the repository, for example `ZnaeW/margin-and-marks`.
- `ghVersion` is a whole number that goes up with each release.
- IINA 1.5.2 checks every time its **Plugins** settings are opened, and when the button there is pressed. It reads `Info.json` from the `main` branch, so GitHub sees a request from that Mac. The plugin itself still has no access to the network.
- If the number went up, IINA installs what the table above says. So raise it only in the merge that is tagged and published right away. Otherwise IINA would offer an update and install the previous package.

If they are added, update `SECURITY.md` and the update steps in the README in the same change.

## IINA's plugin list

The list in **Get Plugins…** comes from `plugins.json` in the [IINA repository](https://github.com/iina/iina#iina-plugins-list). Plugins are added with a pull request, sorted by name. The `id` has to match the `identifier` in `Info.json`, and `url` has to be the repository:

```json
{
  "name": "Margin & Marks",
  "url": "https://github.com/ZnaeW/margin-and-marks",
  "desc": "Mark moments and write notes while you watch, see them on the video, and jump back. Offline.",
  "id": "io.github.znaew.video-notes"
}
```

The list is of community plugins. Being in it doesn't make this one official, so don't describe it that way.
