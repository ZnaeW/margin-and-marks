#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 ZnaeW
#
# Builds the installable plugin and its checksum: sh scripts/package.sh [output folder]
# Only the files listed here are included. Needs zip.
set -eu

FILES="Info.json main.js sidebar.html sidebar.css sidebar.js review.js overlay.html overlay.css overlay.js
lib/common.js lib/library.js lib/media.js lib/storage.js lib/strings.js lib/validation.js LICENSE"

root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "${1:-$root/dist}"
out=$(cd "${1:-$root/dist}" && pwd)
version=$(sed -n 's/.*"version": *"\([0-9.]*\)".*/\1/p' "$root/Info.json")
package="$out/margin-and-marks-$version.iinaplgz"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/lib"
for file in $FILES; do
  cp "$root/$file" "$work/$file"
  chmod 644 "$work/$file"
  # Fixed dates, so that the same sources give the same package.
  TZ=UTC touch -t 202601010000 "$work/$file"
done

# -X leaves out user and group ids, -D leaves out folder entries.
new="$work/package.zip"
# shellcheck disable=SC2086 # The list has to be split into names.
(cd "$work" && TZ=UTC zip -q -X -D "$new" $FILES)
cp "$new" "$package"

cd "$out"
name=$(basename "$package")
if command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$name" >SHA256SUMS.txt
else
  sha256sum "$name" >SHA256SUMS.txt
fi
cat SHA256SUMS.txt
