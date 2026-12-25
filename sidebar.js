// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * The panel. It draws the state that main.js sends and reports what the user
 * does. Notes are always written with textContent, never as HTML, and file paths
 * never reach this page.
 */
(function () {
  const { LIMITS, CATEGORIES, MARK_EARLIER, encodeMessage, decodeMessage, formatTime, noteAt, percentOf, notesToMarkdown } = window.MarginAndMarksCommon;
  const { createTranslator } = window.MarginAndMarksStrings;

  const CONFIRMATION_MS = 4000;
  const COPIED_MS = 2000;
  /** How close to a mark a click has to be, in pixels. */
  const MARK_REACH = 9;
  const $ = (id) => document.getElementById(id);
  const send = (name, value) => iina.postMessage(name, encodeMessage(value));

  let t = createTranslator([]);
  let state = null;
  let shownNotes = "";
  let openToken = null;
  let initialValues = null;
  let fadingNotice = null;
  const expanded = new Set();

  /* ---------- Drawing ---------- */

  function translatePage(languages) {
    t = createTranslator(languages);
    document.querySelectorAll("[data-text]").forEach((node) => {
      node.textContent = t(node.dataset.text);
    });
    $("category").replaceChildren(
      ...["", ...CATEGORIES].map((id) => new Option(t(`category.${id || "none"}`), id))
    );
    $("earlier").replaceChildren(
      ...MARK_EARLIER.map((seconds) => new Option(seconds ? t("earlier.some", { seconds }) : t("earlier.0"), seconds))
    );
  }

  function categoryName(id) {
    const key = `category.${id}`;
    const name = t(key);
    return name === key ? id : name;
  }

  function counted(key, count) {
    return t(`${key}-${count === 1 ? "one" : "many"}`, { count });
  }

  /** Everything that moves with playback: the clock, the timeline and the note being passed. */
  function drawPosition(seconds) {
    $("position").textContent = seconds === null ? "" : formatTime(seconds);
    $("played").style.width = `${percentOf(seconds, state.duration) || 0}%`;
    const note = noteAt(state.notes, seconds);
    const id = note ? note.id : "";
    [...$("marks").children].forEach((mark) => mark.classList.toggle("current", mark.dataset.id === id));
    let changed = null;
    [...$("notes").children].forEach((row) => {
      const isCurrent = row.dataset.id === id;
      if (isCurrent && !row.classList.contains("current")) changed = row;
      row.classList.toggle("current", isCurrent);
      if (isCurrent) row.querySelector(".jump").setAttribute("aria-current", "true");
      else row.querySelector(".jump").removeAttribute("aria-current");
    });
    // Follow along, unless the user is busy in the list.
    if (changed && !$("list-area").matches(":hover, :focus-within")) changed.scrollIntoView({ block: "nearest" });
  }

  function drawTimeline() {
    $("timeline").hidden = $("list-area").hidden || percentOf(0, state.duration) === null;
    $("marks").replaceChildren(...state.notes.map((note) => {
      const mark = document.createElement("div");
      mark.className = "mark";
      mark.dataset.id = note.id;
      mark.title = `${formatTime(note.seconds)} ${note.title || t("list.marker")}`;
      mark.style.left = `${percentOf(note.seconds, state.duration) || 0}%`;
      return mark;
    }));
  }

  /** Marks can be close together, so a click goes to the nearest one. */
  function markNear(x) {
    const near = [...$("marks").children]
      .map((mark) => {
        const box = mark.getBoundingClientRect();
        return { id: mark.dataset.id, distance: Math.abs(box.left + box.width / 2 - x) };
      })
      .sort((a, b) => a.distance - b.distance)[0];
    return near && near.distance <= MARK_REACH ? near.id : null;
  }

  function drawHeader() {
    const locked = Boolean(state.reason || state.problem);
    $("name").textContent = state.name || document.title;
    $("name").title = state.name || "";
    $("position").title = t("actions.position");
    $("add-marker").disabled = locked;
    $("add-note").disabled = locked;
    $("reason").textContent = state.reason ? t(`reason.${state.reason}`) : "";
    const taken = [];
    $("steps").hidden = locked || state.notes.length === 0;
    $("earlier-row").hidden = locked;
    $("earlier").value = state.markEarlier;
    ["marker", "note", "previous", "next"].forEach((name) => {
      const { label, taken: isTaken } = state.shortcuts[name];
      $(`${name}-keys`).textContent = isTaken ? "" : label;
      if (isTaken) taken.push(label);
    });
    $("shortcut-warning").textContent = taken.length ? t("shortcuts.taken", { keys: taken.join(", ") }) : "";
  }

  function drawNote(note) {
    const row = $("note-template").content.firstElementChild.cloneNode(true);
    const part = (name) => row.querySelector(`.${name}`);
    const time = formatTime(note.seconds);
    const title = note.title || t("list.marker");
    row.dataset.id = note.id;
    row.classList.toggle("latest", note.id === state.latestId);
    part("time").textContent = time;
    part("title").textContent = title;
    part("title").classList.toggle("untitled", !note.title);
    part("category").textContent = note.category ? categoryName(note.category) : "";
    part("jump").setAttribute("aria-label", t("list.jump", { time, title }));
    part("edit").textContent = t("list.edit");
    part("edit").setAttribute("aria-label", `${t("list.edit")}: ${time}, ${title}`);
    part("delete").textContent = t("list.delete");
    part("delete").setAttribute("aria-label", `${t("list.delete")}: ${time}, ${title}`);
    part("description").textContent = note.description;
    part("description").hidden = !note.description;
    part("more").hidden = true;
    return row;
  }

  /** Long descriptions start at three lines. Measured, because it depends on the width. */
  function clampDescription(row) {
    const description = row.querySelector(".description");
    const more = row.querySelector(".more");
    if (description.hidden) return;
    description.classList.add("clamped");
    const isLong = description.scrollHeight > description.clientHeight + 1;
    const isOpen = expanded.has(row.dataset.id);
    description.classList.toggle("clamped", isLong && !isOpen);
    more.hidden = !isLong;
    more.textContent = t(isOpen ? "list.less" : "list.more");
    more.setAttribute("aria-expanded", String(isOpen));
  }

  function drawNotes() {
    $("list-area").hidden = Boolean(state.reason || state.problem);
    $("show-on-video").checked = state.showOnVideo;
    const current = JSON.stringify([state.notes, state.latestId]);
    if (current === shownNotes) return;
    const isNew = state.latestId && !shownNotes.includes(`"${state.latestId}"`);
    shownNotes = current;

    // Rows are rebuilt, so keyboard users get their place back afterwards.
    const active = document.activeElement;
    const activeRow = active && active.closest(".note");
    const place = activeRow && {
      id: activeRow.dataset.id,
      index: [...$("notes").children].indexOf(activeRow),
      button: active.classList[0],
    };

    const { notes } = state;
    $("count").textContent =
      notes.length === 0 ? t("list.none") : t(notes.length === 1 ? "list.one" : "list.many", { count: notes.length });
    $("copy").hidden = notes.length === 0;
    $("notes").classList.toggle("long-times", notes.some((note) => note.seconds >= 3600));
    $("notes").replaceChildren(...notes.map(drawNote));
    [...$("notes").children].forEach(clampDescription);

    const rows = [...$("notes").children];
    if (place) {
      const same = rows.find((row) => row.dataset.id === place.id);
      const target = same ? same.querySelector(`.${place.button}`) : (rows[place.index] || rows[rows.length - 1] || null);
      if (target) (same ? target : target.querySelector(".jump")).focus({ preventScroll: true });
    }
    if (isNew) {
      const latest = rows.find((row) => row.dataset.id === state.latestId);
      if (latest) latest.scrollIntoView({ block: "nearest" });
    }
  }

  function drawEditor() {
    const { editor } = state;
    $("editor").hidden = !editor;
    if (!editor) {
      openToken = null;
      return;
    }
    $("editor-heading").textContent = t(editor.isNew ? "editor.new" : "editor.edit");
    $("editor-time").textContent = t("editor.at", { time: formatTime(editor.seconds) });
    $("editor-elsewhere").textContent = editor.elsewhere ? t("editor.elsewhere", { name: editor.elsewhere }) : "";
    $("resume-row").hidden = !editor.canResume;
    // Fill the fields only when a different note opens. Redraws must not touch what is being typed.
    if (openToken !== editor.token) {
      openToken = editor.token;
      ["title", "description", "category"].forEach((name) => {
        $(name).value = editor.values[name];
      });
      $("resume").checked = editor.resume;
      initialValues = JSON.stringify(readEditor());
      askToDiscard(false);
    }
    if (state.focusEditor) focusEditor();
  }

  function drawFeedback() {
    const { problem, notice, unreadable } = state;
    $("problem").hidden = !problem;
    if (problem) {
      $("problem-text").textContent = t(`problem.${problem.code}`);
      $("restore").hidden = problem.restorable === 0;
      $("restore").textContent = counted("problem.restore", problem.restorable);
      $("fresh").hidden = problem.code === "newer";
      $("fresh-detail").hidden = problem.code === "newer";
    }
    $("warning").textContent = [
      state.copyIsCurrent ? "" : t("warning.copy"),
      unreadable ? counted("warning.aside", unreadable) : "",
    ].filter(Boolean).join(" ");

    $("notice").hidden = !notice;
    $("notice").className = notice ? notice.kind : "";
    $("notice-text").textContent = notice ? notice.text : "";
    $("undo").hidden = !(notice && notice.canUndo);
    // Confirmations leave by themselves. Errors and Undo stay until the user decides.
    const fades = Boolean(notice) && notice.kind === "info" && !notice.canUndo;
    $("dismiss").hidden = fades;
    if (fades && fadingNotice !== notice.id) {
      const { id } = notice;
      fadingNotice = id;
      setTimeout(() => send("dismiss", id), CONFIRMATION_MS);
    }
  }

  /* ---------- Editor ---------- */

  function readEditor() {
    return { title: $("title").value, description: $("description").value, category: $("category").value };
  }

  const hasTyped = () => JSON.stringify(readEditor()) !== initialValues;

  function reportTyping() {
    send("typing", Object.assign({ token: openToken, typed: hasTyped() }, readEditor()));
  }

  function save() {
    if (openToken === null) return;
    send("save", Object.assign({ token: openToken, resume: $("resume").checked }, readEditor()));
  }

  function cancel() {
    if (openToken === null) return;
    send("cancel", { token: openToken, resume: $("resume").checked });
  }

  function askToDiscard(asking) {
    $("editor-buttons").hidden = asking;
    $("discard-buttons").hidden = !asking;
    if (asking) $("keep").focus();
  }

  function requestCancel() {
    if (hasTyped()) askToDiscard(true);
    else cancel();
  }

  /** The page can pick the field, but only the app can hand it the keyboard. If it didn't, say so. */
  function focusEditor() {
    $("title").focus();
    $("editor").scrollIntoView({ block: "nearest" });
    setTimeout(() => {
      $("editor-focus").hidden = document.hasFocus();
    }, 200);
  }

  window.addEventListener("focus", () => {
    $("editor-focus").hidden = true;
  });

  $("title").maxLength = LIMITS.title;
  $("description").maxLength = LIMITS.description;
  $("editor").addEventListener("input", reportTyping);
  $("editor").addEventListener("submit", (event) => {
    event.preventDefault();
    save();
  });
  $("editor").addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if ($("discard-buttons").hidden) {
        requestCancel();
      } else {
        askToDiscard(false);
        $("title").focus();
      }
    }
  });
  $("cancel").addEventListener("click", requestCancel);
  $("discard").addEventListener("click", cancel);
  $("keep").addEventListener("click", () => {
    askToDiscard(false);
    $("title").focus();
  });

  /* ---------- Copying ---------- */

  /** Puts text on the clipboard. The clipboard is never read. */
  function copyText(text) {
    const source = document.createElement("textarea");
    source.className = "copy-source";
    source.value = text;
    document.body.append(source);
    source.select();
    const copied = document.execCommand("copy");
    source.remove();
    return copied;
  }

  function copyNotes() {
    const labels = { marker: t("list.marker"), category: categoryName };
    const copied = copyText(notesToMarkdown(state.name, state.notes, labels));
    const result = t(copied ? "list.copied" : "list.copy-failed");
    $("copy").focus();
    $("copy").textContent = result;
    $("copy-status").textContent = result;
    setTimeout(() => {
      $("copy").textContent = t("list.copy");
      $("copy-status").textContent = "";
    }, COPIED_MS);
  }

  /* ---------- Buttons and list ---------- */

  $("add-marker").addEventListener("click", () => send("marker"));
  $("add-note").addEventListener("click", () => send("note"));
  $("go-previous").addEventListener("click", () => send("step", -1));
  $("go-next").addEventListener("click", () => send("step", 1));
  $("earlier").addEventListener("change", (event) => send("mark-earlier", Number(event.target.value)));
  $("undo").addEventListener("click", () => send("undo"));
  $("copy").addEventListener("click", copyNotes);
  $("dismiss").addEventListener("click", () => send("dismiss", state.notice && state.notice.id));
  $("restore").addEventListener("click", () => send("repair", "restore"));
  $("fresh").addEventListener("click", () => send("repair", "fresh"));

  $("show-on-video").addEventListener("change", (event) => send("show-on-video", event.target.checked));

  $("timeline").addEventListener("mousemove", (event) => {
    $("timeline").classList.toggle("on-mark", markNear(event.clientX) !== null);
  });
  $("timeline").addEventListener("click", (event) => {
    const id = markNear(event.clientX);
    if (id !== null) send("jump", id);
  });

  $("notes").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const row = button.closest(".note");
    const { id } = row.dataset;
    if (button.classList.contains("jump")) send("jump", id);
    else if (button.classList.contains("edit")) send("edit", id);
    else if (button.classList.contains("delete")) send("delete", id);
    else {
      if (!expanded.delete(id)) expanded.add(id);
      clampDescription(row);
    }
  });

  $("notes").addEventListener("keydown", (event) => {
    const row = event.target.closest(".note");
    if (!row || event.metaKey || event.ctrlKey || event.altKey) return;
    const next = { ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next) next.querySelector(".jump").focus();
  });

  // Space keeps its usual meaning in a player unless a control has the keyboard.
  document.addEventListener("keydown", (event) => {
    if (event.key !== " " || event.target.closest("input, textarea, select, button")) return;
    event.preventDefault();
    if (!event.repeat) send("toggle-playback");
  });

  // A file or link dropped here would replace the panel. Text can still go into the fields.
  ["dragover", "drop"].forEach((name) => {
    document.addEventListener(name, (event) => {
      const types = [...(event.dataTransfer ? event.dataTransfer.types : [])];
      const isPlainText = types.includes("text/plain") && !types.includes("Files") && !types.includes("text/uri-list");
      if (isPlainText && event.target.closest && event.target.closest("input[type=text], textarea")) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    });
  });

  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    [...$("notes").children].forEach(clampDescription);
  });

  /* ---------- Messages ---------- */

  iina.onMessage("state", (text) => {
    const next = decodeMessage(text);
    if (!next) return;
    if (!state || state.languages.join() !== next.languages.join()) translatePage(next.languages);
    state = next;
    drawHeader();
    drawEditor();
    drawNotes();
    drawTimeline();
    drawPosition(state.seconds);
    drawFeedback();
  });
  iina.onMessage("position", (text) => {
    if (state) drawPosition(decodeMessage(text));
  });

  const reportVisibility = () => send("visible", document.visibilityState === "visible");
  document.addEventListener("visibilitychange", reportVisibility);
  send("ready");
  reportVisibility();
})();
