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
const { core, mpv, event, menu, sidebar, overlay, preferences, input, file, utils, playlist } = iina;

const { MARK_EARLIER, encodeMessage, decodeMessage, formatTime, neighbourNote, foldText } = require("./lib/common.js");
const { createTranslator } = require("./lib/strings.js");
const { describeMedia } = require("./lib/media.js");
const { toDraw, viewLibrary, findMoved, folderOf } = require("./lib/library.js");
const { isObject, isId, storedTags, readFields, readQuery } = require("./lib/validation.js");
const { createStorage, StorageError } = require("./lib/storage.js");

const SHORTCUTS = { marker: "Ctrl+m", note: "Ctrl+n", previous: "Ctrl+j", next: "Ctrl+k", panel: "Ctrl+Shift+n" };
const SHORTCUT_LABELS = { marker: "⌃M", note: "⌃N", previous: "⌃J", next: "⌃K", panel: "⌃⇧N" };
const POSITION_INTERVAL_MS = 500;
const TAGS_SENT = 100;
/** For this long after going to a note, "previous" means the one before it. */
const AT_NOTE_SECONDS = 3;
const OSD_TITLE_LENGTH = 60;
/** How long a note chosen in the library waits for its video to be opened. */
const WAIT_FOR_VIDEO_MS = 10 * 60 * 1000;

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
/** Goes up with each change of video, so that the panel notices one with the same name. */
let mediaCount = 0;

/** The open editor, or null. Its video and time are fixed when it opens. */
let editor = null;
let editorCount = 0;
/** Takes back the last change that offers it, or null. */
let undoChange = null;
/** What the panel is looking for in all the videos: { text, filter, openKey }, or null. */
let library = null;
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

/** What makes the open file recognizable if it is moved or renamed. */
function videoFacts() {
  return { size: mpv.getNumber("file-size"), duration: readNumber("duration") };
}

/** Nobody asked for this write, so if it fails the notes go on as they are. */
function rememberVideo() {
  const { key } = currentMedia();
  if (!key || storage.status().problem) return;
  try {
    storage.describeVideo(key, videoFacts());
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
  }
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

function notesToDraw(media) {
  if (!media.key) return [];
  return storage.notesFor(media.key).map(toDraw);
}

/** Notes saved under another path that may belong to the open video. */
function movedState(media) {
  if (!media.key) return null;
  const { groups, facts } = storage.overview();
  const found = findMoved(groups, facts, Object.assign({ key: media.key }, videoFacts()));
  if (!found) return null;
  const { group, sure } = found;
  return { id: group.notes[0].id, name: group.name, folder: folderOf(group.key), count: group.notes.length, sure };
}

function categoryName(id) {
  return id ? t(`category.${id}`) : "";
}

function libraryState(media) {
  return library && viewLibrary(storage.overview().groups, library, media.key, categoryName);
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
  const { tags, total } = storage.overview();
  sidebar.postMessage(
    "state",
    encodeMessage({
      languages,
      mediaCount,
      name: media.name || null,
      reason: media.reason || null,
      seconds: readNumber("time-pos"),
      duration: readNumber("duration"),
      notes,
      total,
      tags: tags.slice(0, TAGS_SENT),
      moved: movedState(media),
      library: libraryState(media),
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
  const blank = { title: "", description: "", category: "", tags: [] };
  const note = storage.add(
    Object.assign({ mediaKey: moment.media.key, timestampSeconds: moment.seconds }, blank),
    videoFacts()
  );
  latestId = note.id;
  const time = formatTime(moment.seconds);
  setNotice("info", "notice.marker", { time });
  if (!fromPanel) core.osd(t("osd.marker", { time }));
  sendState();
}

function openEditor(fields) {
  editorCount += 1;
  editor = Object.assign(
    { token: editorCount, noteId: null, values: { title: "", description: "", category: "", tags: "" }, pausedByPlugin: false },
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
  const note = requireNote(id);
  closeEditor(true);
  openEditor({
    noteId: note.id,
    media: { key: note.mediaKey, name: describeMedia(note.mediaKey).name },
    seconds: note.timestampSeconds,
    values: fieldValues(Object.assign({}, note, { tags: storedTags(note) })),
  });
  notice = null;
  sendState(true);
}

/** Saved fields as the editor shows them, with the tags in one line. */
function fieldValues({ title, description, category, tags }) {
  return { title, description, category, tags: tags.join(", ") };
}

/** Closes the editor and plays again only if it was this plugin that paused. */
function closeEditor(resume) {
  if (!editor) return;
  const shouldResume = resume && editor.pausedByPlugin && currentMedia().key === editor.media.key;
  editor = null;
  if (shouldResume) core.resume();
}

function storeEditor(typed) {
  // "Sweep" and "sweep" are one tag: the spelling that other notes use stays.
  const known = storage.tagsWithout(editor.noteId);
  const tags = typed.tags.map((tag) => known.find((other) => foldText(other) === foldText(tag)) || tag);
  const fields = Object.assign({}, typed, { tags });
  if (editor.noteId !== null && storage.get(editor.noteId)) return storage.update(editor.noteId, fields);
  // A new note, or one deleted in another window while it was being edited here.
  return storage.add(
    Object.assign({ mediaKey: editor.media.key, timestampSeconds: editor.seconds }, fields),
    editor.media.key === currentMedia().key ? videoFacts() : null
  );
}

function isCurrentEditor(payload) {
  return Boolean(editor) && isObject(payload) && payload.token === editor.token;
}

function rememberTyping(payload) {
  if (!isCurrentEditor(payload)) return;
  let typed = payload;
  // Tags that can't be saved yet must not keep the text from being remembered.
  if (readFields(typed).error) typed = Object.assign({}, payload, { tags: editor.values.tags });
  if (readFields(typed).error) return;
  editor.values = { title: typed.title, description: typed.description, category: typed.category, tags: typed.tags };
  editor.typed = payload.typed === true;
}

function saveEditor(payload) {
  if (!isCurrentEditor(payload)) return sendState();
  const { fields, error } = readFields(payload);
  if (error) return report(`error.${error}`);
  editor.values = fieldValues(fields);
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
  const note = storage.remove(id);
  undoChange = () => {
    storage.putBack(note);
    latestId = note.id;
    setNotice("info", "notice.restored");
  };
  if (editor && editor.noteId === id) closeEditor(false);
  setNotice("info", "notice.deleted", null, { canUndo: true });
  sendState();
}

function undo() {
  if (undoChange) undoChange();
  undoChange = null;
  sendState();
}

function jumpTo(id) {
  const note = requireNote(id);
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
  announce(note, notes);
}

function announce(note, notes) {
  const letters = [...(note.title || t("list.marker"))];
  const title = letters.length > OSD_TITLE_LENGTH ? `${letters.slice(0, OSD_TITLE_LENGTH).join("")}…` : letters.join("");
  core.osd(t("osd.note", { index: notes.findIndex(({ id }) => id === note.id) + 1, count: notes.length, time: formatTime(note.seconds), title }));
}

/* ---------- All the videos ---------- */

/** The saved note with an id that came from the panel. */
function requireNote(id) {
  const note = isId(id) ? storage.get(id) : undefined;
  if (!note) throw new StorageError("not-found");
  return note;
}

/**
 * Goes to a note of any video. Plugins can't open a file without access to all of
 * them, but they can play what is already in the playlist, where IINA puts the other
 * videos of the folder. For the rest, the note waits until the user opens its video.
 */
function goToAny(id) {
  const note = requireNote(id);
  if (note.mediaKey === currentMedia().key) return jumpTo(id);
  // Shared by every window, because the video may open in another one.
  preferences.set("goTo", `${note.id} ${Date.now()}`);
  const index = playlist.list().findIndex((item) => describeMedia(item.filename).key === note.mediaKey);
  if (index >= 0) return playlist.play(index);
  const { name } = describeMedia(note.mediaKey);
  setNotice("info", "notice.open-video", { name, folder: folderOf(note.mediaKey), time: formatTime(note.timestampSeconds) }, { stays: true });
  sendState();
}

/** Once a video has loaded, goes to the note that was waiting for it, if any. */
function goToWaiting() {
  const [id, since] = String(preferences.get("goTo") || "").split(" ");
  if (!id) return;
  const waited = Date.now() - Number(since);
  const note = isId(id) ? storage.get(id) : undefined;
  const expired = !note || !(waited >= 0 && waited < WAIT_FOR_VIDEO_MS);
  if (!expired && note.mediaKey !== currentMedia().key) return;
  preferences.set("goTo", "");
  if (expired) return;
  goTo(note.id, note.timestampSeconds);
  announce(toDraw(note), notesToDraw(currentMedia()));
}

function showLibrary(payload) {
  const query = readQuery(payload);
  library = query && Object.assign({ openKey: library ? library.openKey : null }, query);
  sendState();
}

/** Shows or hides the notes of one video in the list of videos. */
function toggleVideo(id) {
  const { mediaKey: key } = requireNote(id);
  if (library) library.openKey = library.openKey === key ? null : key;
  sendState();
}

/** Gives the notes of another video to the open one: the user says it is the same, somewhere else. */
function bringNotes(id) {
  const media = currentMedia();
  if (media.reason) return report(`reason.${media.reason}`);
  const from = requireNote(id).mediaKey;
  if (from === media.key) return sendState();
  if (editorIsBusy()) return;
  closeEditor(false);
  const moved = storage.moveNotes(from, media.key);
  rememberVideo();
  if (library && library.openKey === from) library.openKey = media.key;
  undoChange = () => {
    storage.undoMove(moved);
    setNotice("info", "notice.moved-back");
  };
  const count = moved.ids.length;
  setNotice("info", `notice.moved-${count === 1 ? "one" : "many"}`, { count }, { canUndo: true });
  sendState();
}

function declineNotes(id) {
  const { key } = currentMedia();
  if (key) storage.decline(requireNote(id).mediaKey, key);
  sendState();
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
    library = null;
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
  on("undo", undo);
  on("jump", jumpTo);
  on("go", goToAny);
  on("library", showLibrary);
  on("library-video", toggleVideo);
  on("bring", bringNotes);
  on("decline", declineNotes);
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
    undoChange = null;
    mediaCount += 1;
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
listen("iina.file-loaded", () => {
  rememberVideo();
  refresh();
  goToWaiting();
});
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
