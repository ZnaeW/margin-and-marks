// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Turns what mpv reports as the open file into the key that notes are stored
 * under: the normalized absolute path, never just the file name.
 */
const REMOTE = /^[a-z][a-z0-9+.-]*:\/\//i;

function normalizePath(path) {
  const parts = [];
  path.split("/").forEach((part) => {
    if (part === "" || part === ".") return;
    if (part === "..") parts.pop();
    else parts.push(part);
  });
  // The same file name can arrive with accents composed or decomposed.
  return `/${parts.join("/")}`.normalize("NFC");
}

/** Returns { key, name } for a local file, or { reason } when notes can't be used. */
function describeMedia(path) {
  if (typeof path !== "string" || path === "") return { reason: "no-media" };
  let local = path;
  if (/^file:\/\//i.test(path)) {
    try {
      local = decodeURIComponent(path.replace(/^file:\/\/(localhost)?/i, ""));
    } catch (_) {
      return { reason: "not-local" };
    }
  }
  if (REMOTE.test(local) || !local.startsWith("/")) return { reason: "not-local" };
  const key = normalizePath(local);
  if (key === "/") return { reason: "not-local" };
  return { key, name: key.slice(key.lastIndexOf("/") + 1) };
}

module.exports = { describeMedia, normalizePath };
