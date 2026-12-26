#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 ZnaeW
#
# Checks that a version is ready to be released: sh scripts/check-release.sh v0.3.0
# The tag, the manifest, the changelog and the release notes have to agree.
set -eu

tag=${1:?"Usage: sh scripts/check-release.sh v<version>"}
cd "$(dirname "$0")/.."
version=$(sed -n 's/.*"version": *"\([0-9.]*\)".*/\1/p' Info.json)
notes="docs/releases/$tag.md"
failed=0

problem() {
  echo "Not ready: $1" >&2
  failed=1
}

[ "$tag" = "v$version" ] || problem "the tag is $tag, but Info.json says $version"
grep -Eq "^## \[$version\] - [0-9]{4}-[0-9]{2}-[0-9]{2}$" CHANGELOG.md ||
  problem "CHANGELOG.md has no date for $version"
if [ ! -f "$notes" ]; then
  problem "$notes is missing"
elif grep -q "PENDING" "$notes"; then
  problem "$notes still has something marked PENDING"
fi

[ "$failed" -eq 0 ] || exit 1
echo "$tag is ready to be released"
