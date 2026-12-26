// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Shared by the plugin runtime (through require) and its pages (through a
 * <script> tag). Nothing here touches IINA, the page or the disk.
 */
(function (scope) {
  const NOTE_SECONDS = 6;
  const LIMITS = { title: 200, description: 5000, tag: 40, tags: 10, search: 200 };
  /** How many seconds before the key press a new note can be placed. */
  const MARK_EARLIER = [0, 2, 3, 5, 10];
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

  /**
   * The next note (`step` 1) or the previous one (-1), or null. `atId` is the note the
   * user has just gone to, if any. Without it, "previous" would keep returning that same
   * note while playback moves on from it, and notes at the same moment would be skipped.
   */
  function neighbourNote(notes, seconds, step, atId) {
    const at = notes.findIndex((note) => note.id === atId);
    if (step < 0) {
      if (at >= 0) return notes[at - 1] || null;
      return notes.filter((note) => note.seconds < seconds - 0.5).pop() || null;
    }
    // After a jump, playback can be slightly before or after the exact time.
    const from = at >= 0 ? seconds - 0.5 : seconds + 0.05;
    return notes.find((note, index) => index > at && note.seconds > from) || null;
  }

  /** Text as it is compared: without case or accents, so "guardia" finds "Guárdia". */
  function foldText(text) {
    return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function queryWords(text) {
    return foldText(text).split(/\s+/).filter(Boolean);
  }

  /**
   * True if a note has every word, in any order, and passes the filter: "", "type:<id>"
   * or "tag:<name>". `extra` is more text to search in, such as the name of its type.
   */
  function noteMatches(note, words, filter, extra) {
    if (filter.startsWith("type:") && note.category !== filter.slice(5)) return false;
    if (filter.startsWith("tag:")) {
      const wanted = foldText(filter.slice(4));
      if (!note.tags.some((tag) => foldText(tag) === wanted)) return false;
    }
    if (words.length === 0) return true;
    const text = foldText([note.title, note.description, note.tags.map((tag) => `#${tag}`).join(" "), extra].join("\n"));
    return words.every((word) => text.includes(word));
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
      const tags = note.tags.map((tag) => ` #${tag.replace(/\s+/g, "-")}`).join("");
      const description = note.description ? `  \n  ${note.description.split("\n").join("  \n  ")}` : "";
      return `- **${formatTime(note.seconds)}** ${note.title || labels.marker}${category}${tags}${description}`;
    });
    return `# ${name}\n\n${lines.join("\n")}\n`;
  }

  const common = {
    LIMITS, CATEGORIES, MARK_EARLIER, encodeMessage, decodeMessage, formatTime, noteAt, neighbourNote, foldText, queryWords,
    noteMatches, percentOf, notesToMarkdown,
  };
  if (typeof module !== "undefined") module.exports = common;
  else scope.MarginAndMarksCommon = common;
})(this);
