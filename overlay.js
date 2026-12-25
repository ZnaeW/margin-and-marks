// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * The marks over the video. This page only draws: it sends nothing back and
 * never receives clicks. Text is written with textContent, never as HTML.
 */
(function () {
  const { decodeMessage, formatTime, noteAt, percentOf } = window.MarginAndMarksCommon;
  const $ = (id) => document.getElementById(id);
  let state = { notes: [], duration: null };

  function drawMarks() {
    $("marks").replaceChildren(...state.notes.map((note) => {
      const mark = document.createElement("div");
      mark.className = "mark";
      mark.dataset.id = note.id;
      mark.style.left = `${percentOf(note.seconds, state.duration) || 0}%`;
      return mark;
    }));
  }

  function drawPosition(seconds) {
    $("played").style.width = `${percentOf(seconds, state.duration) || 0}%`;
    const note = noteAt(state.notes, seconds);
    [...$("marks").children].forEach((mark) => mark.classList.toggle("current", Boolean(note) && mark.dataset.id === note.id));
    // A marker without text has nothing to read, so its mark is enough.
    $("note").hidden = !note || !(note.title || note.description);
    if ($("note").hidden) return;
    $("time").textContent = formatTime(note.seconds);
    $("title").textContent = note.title;
    $("description").textContent = note.description;
  }

  iina.onMessage("state", (text) => {
    const next = decodeMessage(text);
    if (!next) return;
    state = next;
    drawMarks();
    drawPosition(state.seconds);
  });
  iina.onMessage("position", (text) => drawPosition(decodeMessage(text)));
})();
