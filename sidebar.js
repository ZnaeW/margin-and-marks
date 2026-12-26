// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * The panel. It draws the state that main.js sends and reports what the user
 * does. Notes are always written with textContent, never as HTML, and file paths
 * never reach this page.
 */
(function () {
  const { LIMITS, CATEGORIES, MARK_EARLIER, encodeMessage, decodeMessage, formatTime, noteAt, foldText, queryWords, noteMatches,
    percentOf, notesToMarkdown } = window.MarginAndMarksCommon;
  const { createTranslator } = window.MarginAndMarksStrings;
  const { createReview, canReview } = window.MarginAndMarksReview;

  const CONFIRMATION_MS = 4000;
  const COPIED_MS = 2000;
  const SEARCH_DELAY_MS = 120;
  const SUGGESTED_TAGS = 6;
  /** How close to a mark a click has to be, in pixels. */
  const MARK_REACH = 9;
  const $ = (id) => document.getElementById(id);
  const send = (name, value) => iina.postMessage(name, encodeMessage(value));

  let t = createTranslator([]);
  let state = null;
  let shownNotes = "";
  let shownLibrary = "";
  let shownFilters = "";
  /** "video" for the open one, "library" for all of them. */
  let view = "video";
  let mediaCount = null;
  let searchTimer = null;
  let openToken = null;
  let initialValues = null;
  let fadingNotice = null;
  const expanded = new Set();
  const review = createReview({
    watch: (id) => send("go", id),
    describe: (note) => [note.category ? categoryName(note.category) : "", ...note.tags.map((tag) => `#${tag}`)].filter(Boolean).join(" · "),
    changed: () => {
      drawLists();
      if (!review.isOpen() && !$("start-review").hidden) $("start-review").focus();
    },
  });

  /* ---------- Drawing ---------- */

  function translatePage(languages) {
    t = createTranslator(languages);
    review.translate(t);
    document.querySelectorAll("[data-text]").forEach((node) => {
      node.textContent = t(node.dataset.text);
    });
    $("category").replaceChildren(
      ...["", ...CATEGORIES].map((id) => new Option(t(`category.${id || "none"}`), id))
    );
    $("earlier").replaceChildren(
      ...MARK_EARLIER.map((seconds) => new Option(seconds ? t("earlier.some", { seconds }) : t("earlier.0"), seconds))
    );
    $("search").placeholder = t("search.label");
    $("search").setAttribute("aria-label", t("search.label"));
    $("filter").setAttribute("aria-label", t("search.filter"));
    $("views").setAttribute("aria-label", t("views.label"));
    $("tag-suggestions").setAttribute("aria-label", t("editor.tag-suggestions"));
  }

  function categoryName(id) {
    const key = `category.${id}`;
    const name = t(key);
    return name === key ? id : name;
  }

  function counted(key, count, values) {
    return t(`${key}-${count === 1 ? "one" : "many"}`, Object.assign({ count }, values));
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
    $("timeline").hidden = Boolean(state.reason || state.problem) || percentOf(0, state.duration) === null;
    const found = new Set(foundNotes().map((note) => note.id));
    $("marks").replaceChildren(...state.notes.map((note) => {
      const mark = document.createElement("div");
      mark.className = "mark";
      mark.classList.toggle("aside", !found.has(note.id));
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
    $("options").hidden = locked;
    $("show-on-video").checked = state.showOnVideo;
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
    part("tags").replaceChildren(...note.tags.map((tag) => {
      const node = document.createElement("span");
      node.textContent = `#${tag}`;
      return node;
    }));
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

  /* ---------- Lists ---------- */

  const query = () => ({ text: $("search").value, filter: $("filter").value });
  const isSearching = () => queryWords($("search").value).length > 0 || $("filter").value !== "";

  /** The notes of the open video that match what the user is looking for. */
  function foundNotes() {
    if (view !== "video" || !isSearching()) return state.notes;
    const words = queryWords($("search").value);
    return state.notes.filter((note) => noteMatches(note, words, $("filter").value, note.category ? categoryName(note.category) : ""));
  }

  function clearSearch() {
    $("search").value = "";
    $("filter").value = "";
  }

  /** Offers the types and tags that exist, so that no choice comes out empty for no reason. */
  function drawFilters() {
    const inVideo = view === "video";
    const types = CATEGORIES.filter((id) => !inVideo || state.notes.some((note) => note.category === id));
    const used = new Set(state.notes.flatMap((note) => note.tags.map(foldText)));
    const tags = state.tags.filter((tag) => !inVideo || used.has(foldText(tag)));
    const current = JSON.stringify([types, tags, state.languages]);
    if (current === shownFilters) return;
    shownFilters = current;
    const chosen = $("filter").value;
    const group = (label, options) => {
      const node = document.createElement("optgroup");
      node.label = t(label);
      node.append(...options);
      return node;
    };
    $("filter").replaceChildren(new Option(t("search.all"), ""));
    if (types.length) $("filter").append(group("search.types", types.map((id) => new Option(categoryName(id), `type:${id}`))));
    if (tags.length) $("filter").append(group("search.tags", tags.map((tag) => new Option(`#${tag}`, `tag:${tag}`))));
    $("filter").value = chosen;
    if ($("filter").value !== chosen) $("filter").value = "";
  }

  /** Rows are rebuilt, so keyboard users get their place back afterwards. */
  function rebuild(list, rows) {
    const active = document.activeElement;
    const activeRow = active && list.contains(active) ? active.closest("[data-id]") : null;
    const all = () => [...list.querySelectorAll("[data-id]")];
    const place = activeRow && { id: activeRow.dataset.id, index: all().indexOf(activeRow), button: active.classList[0] };
    list.replaceChildren(...rows);
    list.querySelectorAll(".note").forEach(clampDescription);
    if (!place) return;
    const after = all();
    const same = after.find((row) => row.dataset.id === place.id && row.querySelector(`.${place.button}`));
    const other = after[place.index] || after[after.length - 1];
    const target = same ? same.querySelector(`.${place.button}`) : other && other.querySelector(".jump, .toggle");
    if (target) target.focus({ preventScroll: true });
  }

  const longTimes = (notes) => notes.some((note) => note.seconds >= 3600);

  function drawNotes() {
    const isNew = Boolean(state.latestId) && !shownNotes.includes(`"${state.latestId}"`);
    // A note that was just saved has to be seen, even if it isn't what the user was looking for.
    if (view === "video" && isNew && isSearching() && !foundNotes().some((note) => note.id === state.latestId)) clearSearch();
    const notes = foundNotes();
    const current = JSON.stringify([notes, state.latestId]);
    if (current === shownNotes) return;
    shownNotes = current;
    $("notes").classList.toggle("long-times", longTimes(notes));
    rebuild($("notes"), notes.map(drawNote));
    const latest = isNew && [...$("notes").children].find((row) => row.dataset.id === state.latestId);
    if (latest) latest.scrollIntoView({ block: "nearest" });
  }

  function drawVideo(video) {
    const row = $("video-template").content.firstElementChild.cloneNode(true);
    const part = (name) => row.querySelector(`.${name}`);
    row.dataset.id = video.id;
    part("video-name").textContent = video.name;
    part("video-detail").textContent = [
      counted("library.count", video.count),
      t("library.folder", { folder: video.folder }),
      video.current ? t("library.current") : "",
    ].filter(Boolean).join(" · ");
    part("toggle").setAttribute("aria-expanded", String(video.open));
    part("toggle").disabled = state.library.searching;
    part("bring").textContent = counted("library.bring", video.count);
    part("bring").hidden = !video.open || video.current || !state.name || state.library.searching;
    part("notes").hidden = !video.open;
    part("notes").classList.toggle("long-times", longTimes(video.notes));
    part("notes").replaceChildren(...video.notes.map(drawNote));
    return row;
  }

  function drawLibrary() {
    if (!state.library) return;
    const current = JSON.stringify([state.library, state.latestId, state.name]);
    if (current === shownLibrary) return;
    shownLibrary = current;
    rebuild($("library"), state.library.videos.map(drawVideo));
    $("library-more").hidden = !state.library.more;
  }

  /** The notes in view, for reviewing them. In the library, each one says which video it is from. */
  function notesInView() {
    if (view === "video") return foundNotes();
    return state.library ? state.library.videos.flatMap((video) => video.notes.map((note) => Object.assign({ video: video.name }, note))) : [];
  }

  function countText() {
    if (view === "library") {
      const { videos, searching } = state.library || { videos: [], searching: false };
      const found = videos.reduce((sum, video) => sum + video.count, 0);
      if (!searching) return counted("library.videos", videos.length);
      return found ? counted("library.found", found) : t("search.none");
    }
    const { length: count } = state.notes;
    if (!isSearching()) return count === 0 ? t("list.none") : t(count === 1 ? "list.one" : "list.many", { count });
    const { length: shown } = foundNotes();
    return shown ? t("search.some", { shown, count }) : t("search.none");
  }

  function drawMoved() {
    const { moved } = state;
    $("moved").hidden = view !== "video" || !moved;
    if (!moved) return;
    const key = moved.sure ? "moved.sure" : "moved.maybe";
    $("moved-text").textContent = counted(key, moved.count, { name: moved.name, folder: moved.folder });
  }

  /** Everything below the buttons: which notes are in view, and what can be done with them. */
  function drawLists() {
    if (state.total === 0 && view === "library") setView("video");
    const locked = Boolean(state.problem);
    const inVideo = view === "video";
    const nothing = locked || review.isOpen() || (inVideo && Boolean(state.reason));
    $("tools").hidden = locked || review.isOpen() || (Boolean(state.reason) && state.total === 0);
    $("views").hidden = state.total === 0;
    $("view-video").setAttribute("aria-pressed", String(inVideo));
    $("view-library").setAttribute("aria-pressed", String(!inVideo));
    $("finder").hidden = nothing || (inVideo && state.notes.length === 0);
    $("list-header").hidden = nothing;
    $("list-area").hidden = nothing;
    $("notes").hidden = !inVideo;
    $("library").hidden = inVideo;
    if (inVideo) $("library-more").hidden = true;
    drawFilters();
    drawNotes();
    drawLibrary();
    drawMoved();
    const inView = notesInView();
    $("count").textContent = countText();
    $("start-review").hidden = !inView.some(canReview);
    $("copy").hidden = inView.length === 0 || (!inVideo && state.library.more);
  }

  function setView(next) {
    view = next;
    shownLibrary = "";
    send("library", next === "library" ? query() : null);
  }

  /** The open video is searched here. All of them, where the notes are kept. */
  function search() {
    clearTimeout(searchTimer);
    if (view === "library") searchTimer = setTimeout(() => send("library", query()), SEARCH_DELAY_MS);
    drawLists();
    drawTimeline();
    drawPosition(state.seconds);
  }

  function drawEditor() {
    const { editor } = state;
    $("editor").hidden = !editor;
    document.body.classList.toggle("editing", Boolean(editor));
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
      ["title", "description", "category", "tags"].forEach((name) => {
        $(name).value = editor.values[name];
      });
      $("resume").checked = editor.resume;
      initialValues = JSON.stringify(readEditor());
      askToDiscard(false);
      drawSuggestions();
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
    const fades = Boolean(notice) && notice.kind === "info" && !notice.canUndo && !notice.stays;
    $("dismiss").hidden = fades;
    if (fades && fadingNotice !== notice.id) {
      const { id } = notice;
      fadingNotice = id;
      setTimeout(() => send("dismiss", id), CONFIRMATION_MS);
    }
  }

  /* ---------- Editor ---------- */

  function readEditor() {
    return { title: $("title").value, description: $("description").value, category: $("category").value, tags: $("tags").value };
  }

  const hasTyped = () => JSON.stringify(readEditor()) !== initialValues;

  function reportTyping() {
    send("typing", Object.assign({ token: openToken, typed: hasTyped() }, readEditor()));
  }

  /** Tags that exist already: the ones that continue what is being typed, or the most used. */
  function drawSuggestions() {
    const parts = $("tags").value.split(",").map((part) => foldText(part.trim().replace(/^#+/, "")));
    const typing = parts[parts.length - 1];
    const chosen = new Set(parts);
    const suggested = state.tags.filter((tag) => !chosen.has(foldText(tag)) && foldText(tag).includes(typing)).slice(0, SUGGESTED_TAGS);
    $("tag-suggestions").hidden = suggested.length === 0;
    $("tag-suggestions").replaceChildren(...suggested.map((tag) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = tag;
      return button;
    }));
  }

  function addSuggestion(tag) {
    const before = $("tags").value.split(",").slice(0, -1).map((part) => part.trim()).filter(Boolean);
    $("tags").value = `${before.concat(tag).join(", ")}, `;
    $("tags").focus();
    drawSuggestions();
    reportTyping();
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
  $("editor").addEventListener("input", (event) => {
    if (event.target === $("tags")) drawSuggestions();
    reportTyping();
  });
  $("tag-suggestions").addEventListener("click", (event) => {
    if (event.target.closest("button")) addSuggestion(event.target.textContent);
  });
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
    const videos = view === "video" ? [{ name: state.name, notes: foundNotes() }] : state.library.videos.filter((video) => video.open);
    const copied = copyText(videos.map((video) => notesToMarkdown(video.name, video.notes, labels)).join("\n"));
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

  $("view-video").addEventListener("click", () => setView("video"));
  $("view-library").addEventListener("click", () => setView("library"));
  $("search").addEventListener("input", search);
  $("filter").addEventListener("change", search);
  $("search").addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape" && $("search").value) {
      event.preventDefault();
      $("search").value = "";
      search();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      const first = $("list-area").querySelector(".note .jump");
      if (first) first.focus();
    }
  });
  $("bring").addEventListener("click", () => send("bring", state.moved.id));
  $("decline").addEventListener("click", () => send("decline", state.moved.id));
  $("start-review").addEventListener("click", () => review.start(notesInView()));

  $("show-on-video").addEventListener("change", (event) => send("show-on-video", event.target.checked));

  $("timeline").addEventListener("mousemove", (event) => {
    $("timeline").classList.toggle("on-mark", markNear(event.clientX) !== null);
  });
  $("timeline").addEventListener("click", (event) => {
    const id = markNear(event.clientX);
    if (id !== null) send("jump", id);
  });

  $("list-area").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const row = button.closest("[data-id]");
    const { id } = row.dataset;
    if (button.classList.contains("toggle")) send("library-video", id);
    else if (button.classList.contains("bring")) send("bring", id);
    else if (button.classList.contains("jump")) send(view === "video" ? "jump" : "go", id);
    else if (button.classList.contains("edit")) send("edit", id);
    else if (button.classList.contains("delete")) send("delete", id);
    else {
      if (!expanded.delete(id)) expanded.add(id);
      clampDescription(row);
    }
  });

  // Up and down go through notes and videos alike, in the order they are seen.
  $("list-area").addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const row = event.target.closest("[data-id]");
    if (!step || !row || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const stops = [...$("list-area").querySelectorAll(".jump, .toggle:enabled")].filter((node) => node.getClientRects().length);
    const next = stops[stops.indexOf(row.querySelector(".jump, .toggle:enabled")) + step];
    if (next) next.focus();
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
      if (isPlainText && event.target.closest && event.target.closest("input[type=text], input[type=search], textarea")) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    });
  });

  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    $("list-area").querySelectorAll(".note").forEach(clampDescription);
  });

  /* ---------- Messages ---------- */

  iina.onMessage("state", (text) => {
    const next = decodeMessage(text);
    if (!next) return;
    if (!state || state.languages.join() !== next.languages.join()) translatePage(next.languages);
    state = next;
    if (mediaCount !== state.mediaCount) {
      mediaCount = state.mediaCount;
      if (view === "video") clearSearch();
    }
    drawHeader();
    drawEditor();
    drawLists();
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
