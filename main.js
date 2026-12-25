// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Entry point. IINA runs one copy of this file for each player window.
 *
 * It connects the player, the menu, the panel, the marks over the video and the
 * storage. The pages only draw what they receive, and the panel reports what the
 * user did: every decision about which video and which moment a note belongs to
 * is made here.
 */
const { core, mpv, event, menu, sidebar, overlay, preferences, input, file, utils } = iina;

const { MARK_EARLIER, encodeMessage, decodeMessage, formatTime, neighbourNote } = require("./lib/common.js");
const { createTranslator } = require("./lib/strings.js");
const { describeMedia } = require("./lib/media.js");
const { isObject, isId, readFields } = require("./lib/validation.js");
const { createStorage, StorageError } = require("./lib/storage.js");

const SHORTCUTS = { marker: "Ctrl+m", note: "Ctrl+n", previous: "Ctrl+j", next: "Ctrl+k", panel: "Ctrl+Shift+n" };
const SHORTCUT_LABELS = { marker: "⌃M", note: "⌃N", previous: "⌃J", next: "⌃K", panel: "⌃⇧N" };
const POSITION_INTERVAL_MS = 500;
/** For this long after going to a note, "previous" means the one before it. */
const AT_NOTE_SECONDS = 3;
const OSD_TITLE_LENGTH = 60;

const languages = utils.preferredLocalizations();
const t = createTranslator(languages);
const storage = createStorage({ preferences, file, now: () => new Date() });

let panelLoaded = false;
let panelReady = false;
let panelVisible = false;
let polling = false;
let overlayRequested = false;
let overlayLoaded = false;
let overlayVisible = false;
let menuAvailable = null;
let closing = false;
let musicMode = false;
let mediaKey = null;

/** The open editor, or null. Its video and time are fixed when it opens. */
let editor = null;
let editorCount = 0;
let lastDeleted = null;
let notice = null;
let noticeCount = 0;
/** The note last gone to: { id, seconds, landed }. Seeking takes a moment, so it starts as not landed. */
let reached = null;
let latestId = null;

/* ---------- Player ---------- */

function currentMedia() {
  return describeMedia(mpv.getString("path"));
}

/**
 * Reads the video and the time as a pair, straight from mpv. IINA's own copies of
 * these values refresh later and separately, so near a change of video they could
 * pair one file's time with another file's path.
 *
 * The time can be a few seconds before the key press, if the user chose so.
 */
function captureMoment() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const path = mpv.getString("path");
    const seconds = mpv.getNative("time-pos");
    if (path !== mpv.getString("path")) continue;
    const media = describeMedia(path);
    if (media.reason) return { reason: media.reason };
    if (!Number.isFinite(seconds)) return { reason: "loading" };
    return { media, seconds: Math.max(0, Math.round((seconds - markEarlier()) * 1000) / 1000) };
  }
  return { reason: "loading" };
}

function markEarlier() {
  const seconds = preferences.get("markEarlier");
  return MARK_EARLIER.includes(seconds) ? seconds : 0;
}

/* ---------- Panel output ---------- */

function setNotice(kind, key, values, extra) {
  noticeCount += 1;
  notice = Object.assign({ id: noticeCount, kind, text: t(key, values) }, extra);
}

function shortcutState(name) {
  const taken = Boolean(input.getAllKeyBindings()[input.normalizeKeyCode(SHORTCUTS[name])]);
  return { label: SHORTCUT_LABELS[name], taken };
}

function editorState(media) {
  if (!editor) return null;
  return {
    token: editor.token,
    isNew: editor.noteId === null,
    seconds: editor.seconds,
    values: editor.values,
    elsewhere: media.key === editor.media.key ? null : editor.media.name,
    canResume: editor.pausedByPlugin,
    resume: preferences.get("resumeAfterNote") !== false,
  };
}

/** The notes of a video, reduced to what the pages draw. File paths stay out. */
function notesToDraw(media) {
  if (!media.key) return [];
  return storage.notesFor(media.key).map((note) => ({
    id: note.id,
    seconds: note.timestampSeconds,
    title: note.title,
    description: note.description,
    category: note.category,
  }));
}

/** mpv has no value for these while nothing is loaded. */
function readNumber(property) {
  const value = mpv.getNative(property);
  return Number.isFinite(value) ? value : null;
}

function sendState(focusEditor) {
  const media = currentMedia();
  const notes = notesToDraw(media);
  updateOverlay(notes);
  if (!panelReady) return;
  const status = storage.status();
  sidebar.postMessage(
    "state",
    encodeMessage({
      languages,
      name: media.name || null,
      reason: media.reason || null,
      seconds: readNumber("time-pos"),
      duration: readNumber("duration"),
      notes,
      showOnVideo: preferences.get("showOnVideo") !== false,
      markEarlier: markEarlier(),
      editor: editorState(media),
      focusEditor: Boolean(focusEditor),
      latestId,
      notice,
      problem: status.problem,
      copyIsCurrent: status.copyIsCurrent,
      unreadable: status.unreadable,
      shortcuts: {
        marker: shortcutState("marker"),
        note: shortcutState("note"),
        previous: shortcutState("previous"),
        next: shortcutState("next"),
      },
    })
  );
}

/**
 * Shows the notes over the video. The overlay never takes clicks, so IINA's
 * controls work as usual, and it is not even loaded until a video has notes.
 */
function updateOverlay(notes) {
  const duration = readNumber("duration");
  const wanted = notes.length > 0 && duration !== null && preferences.get("showOnVideo") !== false;
  if (wanted && !overlayRequested && core.window.loaded) {
    overlayRequested = true;
    overlay.loadFile("overlay.html");
  }
  if (!overlayLoaded) return;
  if (wanted) overlay.postMessage("state", encodeMessage({ duration, seconds: readNumber("time-pos"), notes }));
  if (wanted === overlayVisible) return;
  overlayVisible = wanted;
  if (wanted) {
    overlay.show();
    followPosition();
  } else {
    overlay.hide();
  }
}

function sendPosition() {
  const message = encodeMessage(readNumber("time-pos"));
  if (panelReady && panelVisible) sidebar.postMessage("position", message);
  if (overlayVisible) overlay.postMessage("position", message);
}

/** Keeps the position moving on screen, only while it can be seen and is playing. */
function followPosition() {
  sendPosition();
  if (polling) return;
  polling = true;
  const step = () => {
    if (!(panelVisible || overlayVisible) || mpv.getFlag("pause") || currentMedia().reason) {
      polling = false;
      return;
    }
    sendPosition();
    setTimeout(step, POSITION_INTERVAL_MS);
  };
  step();
}

/* ---------- Errors ---------- */

/** Shows a problem in the panel, opening it if needed. Nothing fails in silence. */
function report(key) {
  setNotice("error", key);
  if (panelLoaded) sidebar.show();
  sendState();
}

/** Runs one user action. Logs never include paths or note text. */
function run(action) {
  try {
    action();
  } catch (error) {
    if (error instanceof StorageError) {
      report(`error.${error.code}`);
    } else {
      iina.console.error(`Unexpected ${error && error.name}: ${error && error.message}`);
      report("error.unexpected");
    }
  }
}

/* ---------- Actions ---------- */

function requireUnlocked() {
  if (storage.status().problem) throw new StorageError("locked");
}

function addMarker(fromPanel) {
  const moment = captureMoment();
  if (moment.reason) return report(`reason.${moment.reason}`);
  const note = storage.add({
    mediaKey: moment.media.key,
    timestampSeconds: moment.seconds,
    title: "",
    description: "",
    category: "",
  });
  latestId = note.id;
  const time = formatTime(moment.seconds);
  setNotice("info", "notice.marker", { time });
  if (!fromPanel) core.osd(t("osd.marker", { time }));
  sendState();
}

function openEditor(fields) {
  editorCount += 1;
  editor = Object.assign(
    { token: editorCount, noteId: null, values: { title: "", description: "", category: "" }, pausedByPlugin: false },
    fields
  );
}

/** True when an open editor has text that must not be replaced. */
function editorIsBusy() {
  if (!editor || !editor.typed) return false;
  setNotice("info", "notice.finish-first");
  sidebar.show();
  sendState(true);
  return true;
}

function addNoteAndPause() {
  const moment = captureMoment();
  if (moment.reason) return report(`reason.${moment.reason}`);
  requireUnlocked();
  // Music mode has no sidebar to write in, so keep the moment instead of pausing for nothing.
  if (musicMode) return addMarker(false);
  if (editorIsBusy()) return;
  const alreadyPausedByPlugin = Boolean(editor && editor.pausedByPlugin);
  const wasPlaying = !mpv.getFlag("pause");
  if (wasPlaying) core.pause();
  openEditor({ media: moment.media, seconds: moment.seconds, pausedByPlugin: wasPlaying || alreadyPausedByPlugin });
  notice = null;
  sidebar.show();
  sendState(true);
}

function editNote(id) {
  requireUnlocked();
  if (editorIsBusy()) return;
  const note = isId(id) ? storage.get(id) : undefined;
  if (!note) throw new StorageError("not-found");
  closeEditor(true);
  openEditor({
    noteId: note.id,
    media: { key: note.mediaKey, name: describeMedia(note.mediaKey).name },
    seconds: note.timestampSeconds,
    values: { title: note.title, description: note.description, category: note.category },
  });
  notice = null;
  sendState(true);
}

/** Closes the editor and plays again only if it was this plugin that paused. */
function closeEditor(resume) {
  if (!editor) return;
  const shouldResume = resume && editor.pausedByPlugin && currentMedia().key === editor.media.key;
  editor = null;
  if (shouldResume) core.resume();
}

function storeEditor(fields) {
  if (editor.noteId !== null && storage.get(editor.noteId)) return storage.update(editor.noteId, fields);
  // A new note, or one deleted in another window while it was being edited here.
  return storage.add(
    Object.assign({ mediaKey: editor.media.key, timestampSeconds: editor.seconds }, fields)
  );
}

function isCurrentEditor(payload) {
  return Boolean(editor) && isObject(payload) && payload.token === editor.token;
}

function rememberTyping(payload) {
  if (!isCurrentEditor(payload)) return;
  const { fields } = readFields(payload);
  if (!fields) return;
  editor.values = { title: payload.title, description: payload.description, category: payload.category };
  editor.typed = payload.typed === true;
}

function saveEditor(payload) {
  if (!isCurrentEditor(payload)) return sendState();
  const { fields, error } = readFields(payload);
  if (error) return report(`error.${error}`);
  editor.values = fields;
  latestId = storeEditor(fields).id;
  if (editor.pausedByPlugin && typeof payload.resume === "boolean") remember("resumeAfterNote", payload.resume);
  setNotice("info", "notice.saved");
  closeEditor(payload.resume === true);
  sendState();
}

function cancelEditor(payload) {
  if (!isCurrentEditor(payload)) return sendState();
  if (editor.pausedByPlugin && typeof payload.resume === "boolean") remember("resumeAfterNote", payload.resume);
  notice = null;
  closeEditor(payload.resume === true);
  sendState();
}

function remember(key, value) {
  if (preferences.get(key) === value) return;
  preferences.set(key, value);
  preferences.sync();
}

function deleteNote(id) {
  if (!isId(id)) throw new StorageError("not-found");
  lastDeleted = storage.remove(id);
  if (editor && editor.noteId === id) closeEditor(false);
  setNotice("info", "notice.deleted", null, { canUndo: true });
  sendState();
}

function undoDelete() {
  if (!lastDeleted) return sendState();
  storage.putBack(lastDeleted);
  latestId = lastDeleted.id;
  lastDeleted = null;
  setNotice("info", "notice.restored");
  sendState();
}

function jumpTo(id) {
  const note = isId(id) ? storage.get(id) : undefined;
  if (!note) throw new StorageError("not-found");
  if (note.mediaKey !== currentMedia().key) throw new StorageError("other-video");
  goTo(note.id, note.timestampSeconds);
}

function goTo(id, noteSeconds) {
  const duration = readNumber("duration");
  const seconds = duration === null ? noteSeconds : Math.min(noteSeconds, duration);
  reached = { id, seconds, landed: false };
  core.seekTo(seconds);
}

/** Goes to the next note (1) or the previous one (-1), and says which one it is. */
function stepNote(step) {
  const media = currentMedia();
  if (media.reason) return report(`reason.${media.reason}`);
  requireUnlocked();
  const position = readNumber("time-pos");
  if (position === null) return report("reason.loading");
  // Until a jump lands, mpv still gives the old time. Quick presses count from where it is going.
  const seconds = reached && !reached.landed ? reached.seconds : position;
  const since = reached ? seconds - reached.seconds : null;
  const atId = reached && since > -0.5 && since < AT_NOTE_SECONDS ? reached.id : null;
  const notes = notesToDraw(media);
  const note = neighbourNote(notes, seconds, step, atId);
  if (!note) return core.osd(t(step < 0 ? "osd.no-previous" : "osd.no-next"));
  goTo(note.id, note.seconds);
  const letters = [...(note.title || t("list.marker"))];
  const title = letters.length > OSD_TITLE_LENGTH ? `${letters.slice(0, OSD_TITLE_LENGTH).join("")}…` : letters.join("");
  core.osd(t("osd.note", { index: notes.indexOf(note) + 1, count: notes.length, time: formatTime(note.seconds), title }));
}

function togglePlayback() {
  if (currentMedia().reason) return;
  if (mpv.getFlag("pause")) core.resume();
  else core.pause();
}

/* ---------- Menu ---------- */

/**
 * Rebuilds the menu when creating notes becomes possible or impossible. Items are
 * replaced, never edited: IINA frees the real menu item behind them on each update.
 * IINA leaves out any shortcut that the user's key bindings already use.
 */
function updateMenu(refresh) {
  const available = !currentMedia().reason;
  if (available === menuAvailable) return;
  menuAvailable = available;
  const add = (name, action, enabled) => {
    const title = t(`menu.${name}`);
    const label = enabled ? title : t("menu.unavailable", { title });
    menu.addItem(menu.item(label, action, { enabled, keyBinding: input.normalizeKeyCode(SHORTCUTS[name]) }));
  };
  menu.removeAllItems();
  add("marker", () => run(() => addMarker(false)), available);
  add("note", () => run(addNoteAndPause), available);
  add("previous", () => run(() => stepNote(-1)), available);
  add("next", () => run(() => stepNote(1)), available);
  add("panel", () => run(() => { if (panelLoaded) sidebar.show(); }), true);
  if (refresh) menu.forceUpdate();
}

/* ---------- Panel input ---------- */

function loadPanel() {
  if (panelLoaded) return;
  panelLoaded = true;
  sidebar.loadFile("sidebar.html");

  // Listeners go after loadFile(), which clears any that exist.
  const on = (name, handler) => sidebar.onMessage(name, (text) => run(() => handler(decodeMessage(text))));
  on("ready", () => {
    panelReady = true;
    sendState(Boolean(editor));
  });
  on("visible", (visible) => {
    panelVisible = visible === true;
    if (panelVisible) followPosition();
  });
  on("marker", () => addMarker(true));
  on("note", () => addNoteAndPause());
  on("edit", editNote);
  on("typing", rememberTyping);
  on("save", saveEditor);
  on("cancel", cancelEditor);
  on("delete", deleteNote);
  on("undo", undoDelete);
  on("jump", jumpTo);
  on("step", (step) => {
    if (step === 1 || step === -1) stepNote(step);
  });
  on("mark-earlier", (seconds) => {
    if (MARK_EARLIER.includes(seconds)) remember("markEarlier", seconds);
    sendState();
  });
  on("toggle-playback", togglePlayback);
  on("show-on-video", (value) => {
    if (typeof value === "boolean") remember("showOnVideo", value);
    sendState();
  });
  on("dismiss", (id) => {
    if (!notice || id !== notice.id) return;
    notice = null;
    sendState();
  });
  on("repair", (choice) => {
    storage.repair(choice);
    notice = null;
    sendState();
  });
}

/* ---------- Events ---------- */

function refresh() {
  const { key = null } = currentMedia();
  if (key !== mediaKey) {
    mediaKey = key;
    notice = null;
    lastDeleted = null;
    latestId = null;
    reached = null;
    // The pause belonged to the previous video, so it is no longer ours to undo.
    if (editor && editor.media.key !== key) editor.pausedByPlugin = false;
  }
  // While a window closes, IINA may be quitting and has its menus locked.
  updateMenu(!closing);
  sendState();
  followPosition();
}

function onFileStarted() {
  closing = false;
  refresh();
}

function onWindowClose() {
  closing = true;
  // Closing the window or quitting must not lose text that is still in the editor.
  if (editor && editor.typed) {
    const { fields } = readFields(editor.values);
    if (fields && (fields.title || fields.description)) storeEditor(fields);
  }
  editor = null;
  refresh();
}

const listen = (name, handler) => event.on(name, () => run(handler));
listen("iina.window-loaded", () => {
  loadPanel();
  // The file can be known before the window exists.
  refresh();
});
// IINA also sends this for panels and for other plugins, so it can arrive early or more than once.
listen("iina.plugin-overlay-loaded", () => {
  if (!overlayRequested) return;
  overlayLoaded = true;
  overlayVisible = false;
  updateOverlay(notesToDraw(currentMedia()));
});
listen("iina.file-started", onFileStarted);
listen("iina.file-loaded", refresh);
listen("mpv.end-file", refresh);
listen("mpv.playback-restart", () => {
  if (reached) reached.landed = true;
  sendPosition();
});
listen("mpv.pause.changed", () => {
  if (!mpv.getFlag("pause")) {
    // Playing again while a note is open is the user's decision. Leave it alone from here on.
    if (editor && editor.pausedByPlugin) {
      editor.pausedByPlugin = false;
      sendState();
    }
    followPosition();
  }
});
listen("iina.window-main.changed", () => sendState());
listen("iina.window-will-close", onWindowClose);
event.on("iina.music-mode.changed", (active) => { musicMode = active === true; });

updateMenu(false);
// Enabling or reloading the plugin while a video is open: the events above are already past.
if (core.window.loaded) run(() => { loadPanel(); refresh(); });
