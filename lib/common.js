// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Shared by the plugin runtime (through require) and its pages (through a
 * <script> tag). Nothing here touches IINA, the page or the disk.
 */
(function (scope) {
  const NOTE_SECONDS = 6;
  const LIMITS = { title: 200, description: 5000 };
  const CATEGORIES = ["concept", "detail", "technique", "question", "exercise", "review"];

  /*
   * Every message between the runtime and the panel is one percent-encoded
   * string. IINA pastes outgoing messages into a JavaScript template literal
   * without escaping them, so a note containing a backtick would break the panel
   * or run as code. Percent-encoding leaves no character that can do that.
   */
  function encodeMessage(value) {
    return encodeURIComponent(JSON.stringify(value === undefined ? null : value));
  }

  /** Returns undefined for anything that is not a well-formed message. */
  function decodeMessage(text) {
    if (typeof text !== "string") return undefined;
    try {
      return JSON.parse(decodeURIComponent(text));
    } catch (_) {
      return undefined;
    }
  }

  /** 261.9 -> "04:21", 3861 -> "1:04:21". Rounds down, like a player clock. */
  function formatTime(seconds) {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    const two = (n) => String(n).padStart(2, "0");
    const hours = Math.floor(total / 3600);
    const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
    return hours > 0 ? `${hours}:${rest}` : rest;
  }

  /**
   * The note that playback is at: the last one reached in the previous few seconds.
   * The small lead covers the gap between two position updates.
   */
  function noteAt(notes, seconds) {
    if (!Number.isFinite(seconds)) return null;
    let found = null;
    notes.forEach((note) => {
      const since = seconds - note.seconds;
      if (since >= -0.3 && since < NOTE_SECONDS && (!found || note.seconds >= found.seconds)) found = note;
    });
    return found;
  }

  /** Where a time falls on a timeline, from 0 to 100, or null if the duration is unknown. */
  function percentOf(seconds, duration) {
    if (!Number.isFinite(seconds) || !Number.isFinite(duration) || duration <= 0) return null;
    return Math.min(100, Math.max(0, (seconds / duration) * 100));
  }

  /**
   * All the notes of a video as Markdown, readable as plain text too.
   * `labels.marker` names notes without a title, `labels.category(id)` names a type.
   * Lines end in two spaces because Markdown would otherwise join them into one.
   */
  function notesToMarkdown(name, notes, labels) {
    const lines = notes.map((note) => {
      const category = note.category ? ` (${labels.category(note.category)})` : "";
      const description = note.description ? `  \n  ${note.description.split("\n").join("  \n  ")}` : "";
      return `- **${formatTime(note.seconds)}** ${note.title || labels.marker}${category}${description}`;
    });
    return `# ${name}\n\n${lines.join("\n")}\n`;
  }

  const common = { LIMITS, CATEGORIES, encodeMessage, decodeMessage, formatTime, noteAt, percentOf, notesToMarkdown };
  if (typeof module !== "undefined") module.exports = common;
  else scope.MarginAndMarksCommon = common;
})(this);
