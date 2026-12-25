# Releasing

## Before the first release

- [ ] Every row of the manual table in [testing.md](testing.md) is checked in the real app.
- [ ] The two-week pilot is over and no note was lost.
- [ ] `git log` shows only the author's public identity, and no commit contains private data. Check this one before the first push too.
- [ ] The images in the README are screenshots taken in IINA, with a neutral video.
- [ ] The status note is removed from the README.
- [ ] On GitHub, private vulnerability reporting is enabled in **Settings → Security**.

## Each version

1. Update `version` in `Info.json` and add the date to its section in `CHANGELOG.md`.
2. Run both test suites and the manual checks for what changed.
3. Build with `sh scripts/package.sh`.
4. Commit, then tag, for example `git tag -a v0.3.0 -m "Margin & Marks 0.3.0"`.
5. Create a GitHub release from the tag. Attach the `.iinaplgz` file and its `.sha256`, and paste the changelog section.
6. Install the released file in IINA and check that it opens.

## Updates from inside IINA

IINA offers updates to plugins that declare `ghRepo` and `ghVersion` in `Info.json`. They are left out for now, so nothing is ever checked online. Adding them is a decision to make before the first public release:

- `ghRepo` is the repository, for example `ZnaeW/margin-and-marks`.
- `ghVersion` is a whole number that goes up with each release.
- IINA 1.5.2 checks only when the user asks for it. It reads `Info.json` from the `main` branch, then installs the `.iinaplgz` attached to the latest release.

If they are added, update `SECURITY.md` in the same change.

## IINA's plugin list

The list in IINA's settings comes from `plugins.json` in the [IINA repository](https://github.com/iina/iina). Plugins are added with a pull request, in alphabetical order:

```json
{
  "name": "Margin & Marks",
  "url": "https://github.com/ZnaeW/margin-and-marks",
  "desc": "Mark moments and write notes while you watch, see them on the video, and jump back. Offline.",
  "id": "io.github.znaew.video-notes"
}
```
