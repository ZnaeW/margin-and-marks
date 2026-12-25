// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Shared by the plugin runtime (through require) and the panel (through a
 * <script> tag). Nothing here touches IINA, the page or the disk.
 */
(function (scope) {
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

  const common = { LIMITS, CATEGORIES, encodeMessage, decodeMessage, formatTime };
  if (typeof module !== "undefined") module.exports = common;
  else scope.VideoNotesCommon = common;
})(this);
