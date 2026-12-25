// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Review: shows the title of a note, waits for the user to remember the rest, and
 * then shows it. A note that needed another try comes back at the end. Nothing is
 * saved: closing the panel ends it.
 */
(function (scope) {
  const { formatTime } = scope.MarginAndMarksCommon;
  const $ = (id) => document.getElementById(id);

  /** Without a title there is no question to ask. */
  const canReview = (note) => note.title !== "";

  function shuffled(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i -= 1) {
      const other = Math.floor(Math.random() * (i + 1));
      [result[i], result[other]] = [result[other], result[i]];
    }
    return result;
  }

  /**
   * @param watch     goes to the moment of a note, given its id
   * @param describe  the type and tags of a note, as text
   * @param changed   called when the review opens or closes
   */
  function createReview({ watch, describe, changed }) {
    let t = (key) => key;
    let cards = [];
    let queue = null;
    let repeated = new Set();

    const counted = (key, count) => t(`${key}-${count === 1 ? "one" : "many"}`, { count });

    /** `answered` is whether the note itself is in view. */
    function draw(answered) {
      const note = queue && queue[0];
      const done = Boolean(queue) && !note;
      $("review").hidden = !queue;
      $("review-card").hidden = !note;
      $("review-done").hidden = !done;
      if (done) {
        $("review-summary").textContent = [
          counted("review.done", cards.length),
          repeated.size ? counted("review.repeated", repeated.size) : "",
        ].filter(Boolean).join(" ");
        $("review-close").focus();
      }
      if (!note) return;
      $("review-left").textContent = t("review.left", { count: queue.length });
      $("review-title").textContent = note.title;
      $("review-about").textContent = [note.video, describe(note)].filter(Boolean).join(" · ");
      $("review-question").hidden = answered;
      $("review-show").hidden = answered;
      $("review-answer").hidden = !answered;
      $("review-time").textContent = formatTime(note.seconds);
      $("review-text").textContent = note.description || t("review.no-text");
      $("review-text").classList.toggle("hint", !note.description);
      $(answered ? "review-got" : "review-show").focus({ preventScroll: true });
      $("review").scrollIntoView({ block: "nearest" });
    }

    function start(notes) {
      cards = notes.filter(canReview);
      if (cards.length === 0) return;
      queue = shuffled(cards);
      repeated = new Set();
      changed();
      draw(false);
    }

    function close() {
      if (!queue) return;
      queue = null;
      draw(false);
      changed();
    }

    function answer(knewIt) {
      const note = queue.shift();
      if (!knewIt) {
        repeated.add(note.id);
        queue.push(note);
      }
      draw(false);
    }

    $("review-show").addEventListener("click", () => draw(true));
    $("review-watch").addEventListener("click", () => watch(queue[0].id));
    $("review-again").addEventListener("click", () => answer(false));
    $("review-got").addEventListener("click", () => answer(true));
    $("review-end").addEventListener("click", close);
    $("review-close").addEventListener("click", close);
    $("review-restart").addEventListener("click", () => start(cards));
    $("review").addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    });

    return { start, close, isOpen: () => queue !== null, translate: (translator) => { t = translator; } };
  }

  scope.MarginAndMarksReview = { createReview, canReview };
})(this);
