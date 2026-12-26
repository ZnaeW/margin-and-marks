const test = require("node:test");
const assert = require("node:assert/strict");
const { HALF_GUARD, launchApp, connectPanel, readOverlay, start } = require("./support/helpers.js");

const saved = (app) => JSON.parse(JSON.parse(app.disk.preferences).library).notes;

test("the shortcut saves a marker at the exact time without interrupting playback", () => {
  const { app, player, panel } = start({ position: 1472.3517 });
  assert.ok(player.press("Ctrl+m"));
  assert.equal(player.paused, false);
  assert.equal(saved(app)[0].timestampSeconds, 1472.352);
  assert.equal(saved(app)[0].mediaKey, HALF_GUARD);
  assert.match(panel.receive().notice.text, /24:32/);
  assert.equal(player.sidebarVisible, false);
});

test("a marker works at the very start and at the very end", () => {
  const { app, player } = start({ position: 0, duration: 60 });
  player.press("Ctrl+m");
  player.position = 60;
  player.press("Ctrl+m");
  assert.deepEqual(saved(app).map((note) => note.timestampSeconds), [0, 60]);
});

test("the time of a note is fixed when the editor opens", () => {
  const { app, player, panel } = start({ position: 832.5 });
  player.press("Ctrl+n");
  assert.equal(player.paused, true);
  assert.equal(player.sidebarVisible, true);
  assert.equal(panel.receive().focusEditor, true);
  player.position = 900;
  panel.save({ title: "Elbow position", description: "Keep it in", category: "detail" });
  const [note] = saved(app);
  assert.equal(note.timestampSeconds, 832.5);
  assert.deepEqual([note.title, note.description, note.category], ["Elbow position", "Keep it in", "detail"]);
  assert.equal(panel.state.editor, null);
});

test("playback resumes only when the plugin paused it and the user wants it", () => {
  const { player, panel } = start();
  player.press("Ctrl+n");
  panel.save({ title: "a" });
  assert.equal(player.paused, false, "was playing, so it plays again");

  player.press("Ctrl+n");
  panel.save({ title: "b" }, { resume: false });
  assert.equal(player.paused, true, "the user unticked resume");

  player.press("Ctrl+n");
  assert.equal(panel.receive().editor.canResume, false);
  panel.save({ title: "c" });
  assert.equal(player.paused, true, "was already paused");

  player.setPaused(false);
  player.press("Ctrl+n");
  assert.equal(panel.receive().editor.resume, false, "the last choice is remembered");
  panel.send("cancel", { token: panel.state.editor.token, resume: true });
  assert.equal(player.paused, false, "cancel restores playback too");
});

test("the user's own play and pause win while a note is open", () => {
  const { player, panel } = start();
  player.press("Ctrl+n");
  player.setPaused(false);
  player.setPaused(true);
  panel.save({ title: "a" });
  assert.equal(player.paused, true);
});

test("a note stays with its video when the video changes", () => {
  const { app, player, panel } = start({ position: 100 });
  player.press("Ctrl+n");
  panel.type({ title: "Under" });
  player.open("/Videos/Other.mp4", { position: 5, paused: true });
  const state = panel.receive();
  assert.equal(state.name, "Other.mp4");
  assert.equal(state.editor.elsewhere, "Half Guard.mp4");
  panel.save({ title: "Underhook" });
  assert.deepEqual([saved(app)[0].mediaKey, saved(app)[0].timestampSeconds], [HALF_GUARD, 100]);
  assert.equal(panel.state.notes.length, 0, "not listed under the new video");
  assert.equal(player.paused, true, "the new video is left as it was");
});

test("videos with the same name in different folders keep separate notes", () => {
  const { player, panel } = start();
  player.press("Ctrl+m");
  player.open("/Videos/Volume 2/Half Guard.mp4", { position: 10 });
  assert.equal(panel.receive().notes.length, 0);
  player.press("Ctrl+m");
  player.press("Ctrl+m");
  assert.equal(panel.receive().notes.length, 2);
  player.open(HALF_GUARD);
  assert.equal(panel.receive().notes.length, 1);
});

test("notes come back in order after quitting", () => {
  const { app, player } = start({ position: 300 });
  player.press("Ctrl+m");
  player.position = 20;
  player.press("Ctrl+m");
  player.closeWindow();
  app.quit();
  const reopened = app.openPlayer();
  reopened.open(HALF_GUARD);
  assert.deepEqual(connectPanel(reopened).state.notes.map((note) => note.seconds), [20, 300]);
});

test("one click goes to the note, and never to another video's", () => {
  const { player, panel } = start({ position: 1155.25 });
  player.press("Ctrl+m");
  const [{ id }] = panel.receive().notes;
  player.position = 5;
  panel.send("jump", id);
  assert.deepEqual(player.seeks, [1155.25]);
  assert.equal(player.paused, false);
  player.open("/Videos/Other.mp4");
  panel.send("jump", id);
  assert.equal(player.seeks.length, 1);
  assert.equal(panel.state.notice.kind, "error");
});

test("a note beyond the end of a replaced file goes to the end", () => {
  const { player, panel } = start({ position: 3000 });
  player.press("Ctrl+m");
  player.open(HALF_GUARD, { duration: 100 });
  panel.send("jump", panel.receive().notes[0].id);
  assert.deepEqual(player.seeks, [100]);
});

test("notes can be edited, deleted and restored from the panel", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  const [{ id }] = panel.receive().notes;
  panel.send("edit", id);
  assert.equal(player.paused, false, "editing doesn't pause");
  panel.save({ title: "Entry", category: "technique" });
  assert.equal(panel.state.notes[0].title, "Entry");
  panel.send("delete", id);
  assert.equal(saved(app).length, 0);
  assert.equal(panel.state.notice.canUndo, true);
  panel.send("undo");
  assert.equal(saved(app)[0].title, "Entry");
});

test("text being written is not replaced by another note", () => {
  const { player, panel } = start({ position: 10 });
  player.press("Ctrl+n");
  panel.type({ title: "Half written" });
  player.position = 50;
  player.press("Ctrl+n");
  const { editor, notice } = panel.receive();
  assert.deepEqual([editor.seconds, editor.values.title], [10, "Half written"]);
  assert.match(notice.text, /open note first/);
  player.press("Ctrl+m");
  assert.equal(panel.receive().editor.values.title, "Half written", "a quick marker is still possible");
  assert.equal(panel.state.notes.length, 1);
});

test("an editor with nothing written moves to the new moment", () => {
  const { player, panel } = start({ position: 10 });
  player.press("Ctrl+n");
  player.position = 50;
  player.press("Ctrl+n");
  assert.equal(panel.receive().editor.seconds, 50);
  panel.save({});
  assert.equal(player.paused, false, "still knows it was playing before");
});

test("closing the window saves text that was still in the editor", () => {
  const { app, player, panel } = start({ position: 77 });
  player.press("Ctrl+n");
  panel.type({ title: "Unsaved thought" });
  player.closeWindow();
  assert.deepEqual([saved(app)[0].title, saved(app)[0].timestampSeconds], ["Unsaved thought", 77]);
});

test("closing the window with an empty editor saves nothing", () => {
  const { app, player } = start();
  player.press("Ctrl+n");
  player.closeWindow();
  assert.equal(app.disk.preferences, null);
});

test("two windows share notes and don't lose any", () => {
  const { app, player, panel } = start({ position: 1 });
  const other = app.openPlayer();
  other.open(HALF_GUARD, { position: 2 });
  const otherPanel = connectPanel(other);
  player.press("Ctrl+m");
  other.press("Ctrl+m");
  player.press("Ctrl+n");
  other.press("Ctrl+m");
  panel.save({ title: "mine" });
  assert.equal(saved(app).length, 4);
  other.focusWindow();
  assert.equal(otherPanel.receive().notes.length, 4);
});

test("a note deleted in another window while being edited is not lost", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  const [{ id }] = panel.receive().notes;
  panel.send("edit", id);
  const other = app.openPlayer();
  other.open(HALF_GUARD);
  connectPanel(other).send("delete", id);
  panel.save({ title: "Still here" });
  assert.deepEqual(saved(app).map((note) => note.title), ["Still here"]);
});

test("notes are unavailable without a local video, and the reason is shown", () => {
  const app = launchApp();
  const player = app.openPlayer();
  assert.equal(player.press("Ctrl+m"), false);
  assert.match(player.menuTitles()[0], /open a local video first/);
  player.open("https://example.test/stream.m3u8");
  const panel = connectPanel(player);
  assert.equal(panel.state.reason, "not-local");
  assert.equal(player.press("Ctrl+n"), false);
  panel.send("marker");
  assert.equal(panel.state.notice.kind, "error");
  assert.equal(app.disk.preferences, null);
  player.open(HALF_GUARD);
  assert.equal(panel.receive().reason, null);
  assert.ok(player.press("Ctrl+m"));
  player.stop();
  assert.equal(panel.receive().reason, "no-media");
});

test("a video that is still loading gives a reason instead of a wrong time", () => {
  const { app, player, panel } = start();
  player.position = null;
  player.press("Ctrl+m");
  assert.match(panel.receive().notice.text, /still loading/);
  assert.equal(app.disk.preferences, null);
});

test("the time is never paired with a different video", () => {
  const { app, player } = start({ position: 500 });
  const { path } = player.properties;
  let reads = 0;
  player.properties.path = () => {
    reads += 1;
    if (reads === 2) player.open("/Videos/Next.mp4", { position: 0.5 });
    return path();
  };
  player.press("Ctrl+m");
  assert.deepEqual([saved(app)[0].mediaKey, saved(app)[0].timestampSeconds], ["/Videos/Next.mp4", 0.5]);
});

test("a shortcut already used by the user's key bindings is left alone", () => {
  const app = launchApp();
  app.keyBindings["Ctrl+m"] = { action: "screenshot" };
  const player = app.openPlayer();
  player.open(HALF_GUARD);
  const panel = connectPanel(player);
  assert.equal(player.press("Ctrl+m"), false);
  assert.equal(panel.state.shortcuts.marker.taken, true);
  assert.equal(panel.state.shortcuts.note.taken, false);
  assert.ok(player.choose("Add Marker"));
  assert.equal(panel.receive().notes.length, 1);
});

test("the plugin works when it is enabled with a video already open", () => {
  const app = launchApp();
  const player = app.openPlayer({ windowLoaded: true, media: HALF_GUARD, position: 42 });
  const panel = connectPanel(player);
  assert.equal(panel.state.name, "Half Guard.mp4");
  assert.ok(player.press("Ctrl+m"));
  assert.equal(panel.receive().notes[0].seconds, 42);
});

test("reloading the panel brings back the text being written", () => {
  const { player, panel } = start();
  player.press("Ctrl+n");
  panel.type({ title: "Draft" });
  assert.equal(connectPanel(player).state.editor.values.title, "Draft");
});

test("a failure is shown even if the panel was closed", () => {
  const { app, player, panel } = start();
  app.memory.library = "{broken";
  player.press("Ctrl+m");
  assert.equal(player.sidebarVisible, true);
  assert.equal(panel.receive().problem.code, "damaged");
  assert.equal(panel.state.notice.kind, "error");
  assert.equal(app.memory.library, "{broken");
  panel.send("repair", "fresh");
  assert.equal(panel.state.problem, null);
  assert.ok(player.press("Ctrl+m"));
});

test("text stays in the editor when it can't be saved", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+n");
  panel.receive();
  app.memory.library = "{broken";
  panel.save({ title: "Precious" });
  assert.equal(panel.state.editor.values.title, "Precious");
  panel.send("repair", "fresh");
  panel.save({ title: "Precious" });
  assert.equal(saved(app)[0].title, "Precious");
});

test("malformed panel messages change nothing", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  const before = app.disk.preferences;
  const names = ["ready", "visible", "edit", "typing", "save", "cancel", "delete", "undo", "jump", "dismiss", "repair", "show-on-video", "step", "mark-earlier", "go", "library", "library-video", "bring", "decline", "unknown"];
  const bodies = [undefined, "null", "5", "true", '"%"', '"text"', "[]", '{"token":1}', '{"__proto__":{"x":1}}'];
  names.forEach((name) => bodies.forEach((body) => player.fromPanel(name, body)));
  names.forEach((name) => [null, [], {}, "../../etc", 1e999, { token: 99, title: "x", description: "", category: "" }]
    .forEach((value) => panel.send(name, value)));
  assert.equal(app.disk.preferences, before);
  assert.equal(player.seeks.length, 0);
  assert.equal({}.x, undefined);
});

test("hostile text is stored and shown as text", () => {
  const { player, panel } = start();
  const text = "`); globalThis.hacked = true; (`${globalThis.hacked = true}` <img src=x onerror=alert(1)> \\";
  player.press("Ctrl+n");
  panel.save({ title: text, description: text });
  assert.equal(panel.state.notes[0].description, text);
  assert.equal(globalThis.hacked, undefined);
});

test("paths and note text stay out of the log and paths stay out of the panel", () => {
  const { app, player, panel } = start();
  const sent = [];
  const { iina } = player;
  const { postMessage } = iina.sidebar;
  iina.sidebar.postMessage = (name, data) => { sent.push(decodeURIComponent(data)); postMessage(name, data); };
  player.press("Ctrl+n");
  panel.save({ title: "Private title" });
  app.memory.library = "{broken";
  player.press("Ctrl+m");
  player.overlayOutbox.length = 0;
  const { overlay } = iina;
  const postOverlay = overlay.postMessage;
  overlay.postMessage = (name, data) => { sent.push(decodeURIComponent(data)); postOverlay(name, data); };
  app.advance(50);
  assert.ok(sent.some((text) => text.includes("Private title")));
  assert.ok(!sent.join().includes("/Videos"));
  assert.ok(!app.log.join().includes("/Videos"));
  assert.ok(!app.log.join().includes("Private title"));
});

test("the clock runs only while the panel is visible and the video plays", () => {
  const { app, player, panel } = start({ position: 10 });
  panel.receive();
  player.position = 11;
  app.advance(600);
  panel.receive();
  assert.equal(panel.position, 11);
  panel.send("visible", false);
  app.advance(1000);
  player.outbox.length = 0;
  app.advance(5000);
  assert.equal(player.outbox.length, 0);
  assert.equal(app.pendingTimers(), 0, "nothing keeps running in the background");
  panel.send("visible", true);
  assert.equal(app.pendingTimers(), 1);
  player.setPaused(true);
  app.advance(1000);
  assert.equal(app.pendingTimers(), 0);
});

test("a confirmation can only dismiss itself", () => {
  const { player, panel } = start();
  player.press("Ctrl+m");
  const { id } = panel.receive().notice;
  player.press("Ctrl+m");
  panel.send("dismiss", id);
  assert.ok(panel.state.notice);
  panel.send("dismiss", panel.state.notice.id);
  assert.equal(panel.state.notice, null);
});

test("in music mode, which has no panel, a note becomes a marker", () => {
  const { player, panel } = start();
  player.emit("iina.music-mode.changed", true);
  player.press("Ctrl+n");
  assert.equal(player.paused, false);
  assert.equal(panel.receive().editor, null);
  assert.equal(panel.state.notes.length, 1);
  player.emit("iina.music-mode.changed", false);
  player.press("Ctrl+n");
  assert.ok(panel.receive().editor);
});

test("space in the panel plays and pauses", () => {
  const { player, panel } = start();
  panel.send("toggle-playback");
  assert.equal(player.paused, true);
  panel.send("toggle-playback");
  assert.equal(player.paused, false);
});

test("a new note is marked over the video, even with the panel closed", () => {
  const { app, player, panel } = start({ position: 261.9 });
  panel.send("visible", false);
  assert.equal(readOverlay(app, player).visible, false);
  assert.equal(player.overlayFile, null, "nothing is loaded for a video without notes");
  player.press("Ctrl+m");
  const seen = readOverlay(app, player);
  assert.equal(seen.visible, true);
  assert.equal(seen.state.duration, 3300);
  assert.deepEqual(seen.state.notes.map((note) => note.seconds), [261.9]);
});

test("the marks are there when a video with notes is opened again", () => {
  const { app, player } = start();
  player.press("Ctrl+m");
  app.quit();
  const reopened = app.openPlayer();
  reopened.open(HALF_GUARD);
  assert.equal(readOverlay(app, reopened).state.notes.length, 1);
  assert.equal(reopened.overlayVisible, true);
});

test("the marks belong to the open video", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  assert.equal(readOverlay(app, player).visible, true);
  player.open("/Videos/Other.mp4");
  assert.equal(readOverlay(app, player).visible, false);
  player.open(HALF_GUARD);
  assert.equal(readOverlay(app, player).visible, true);
  panel.send("delete", panel.receive().notes[0].id);
  assert.equal(readOverlay(app, player).visible, false, "no notes left");
  panel.send("undo");
  assert.equal(readOverlay(app, player).visible, true);
  player.closeWindow();
  assert.equal(readOverlay(app, player).visible, false);
});

test("the marks can be turned off, and the choice is remembered", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  readOverlay(app, player);
  assert.equal(panel.receive().showOnVideo, true);
  panel.send("show-on-video", "yes");
  assert.equal(panel.state.showOnVideo, true, "only true or false is accepted");
  panel.send("show-on-video", false);
  assert.equal(readOverlay(app, player).visible, false);
  app.quit();
  const reopened = app.openPlayer();
  reopened.open(HALF_GUARD);
  assert.equal(readOverlay(app, reopened).visible, false);
  const again = connectPanel(reopened);
  assert.equal(again.state.showOnVideo, false);
  again.send("show-on-video", true);
  assert.equal(readOverlay(app, reopened).visible, true);
});

test("the position over the video moves only while it plays and there are notes", () => {
  const { app, player, panel } = start({ position: 10 });
  panel.send("visible", false);
  app.advance(1000);
  assert.equal(app.pendingTimers(), 0, "no notes and no panel, so nothing runs");
  player.press("Ctrl+m");
  readOverlay(app, player);
  player.position = 12;
  app.advance(600);
  assert.equal(readOverlay(app, player).position, 12);
  player.setPaused(true);
  app.advance(1000);
  assert.equal(app.pendingTimers(), 0);
  panel.send("jump", panel.receive().notes[0].id);
  player.emit("mpv.playback-restart");
  assert.equal(readOverlay(app, player).position, 10, "a jump while paused is shown at once");
});

test("other pages loading don't confuse the marks", () => {
  const { app, player } = start();
  player.emit("iina.plugin-overlay-loaded");
  player.press("Ctrl+m");
  player.emit("iina.plugin-overlay-loaded");
  const seen = readOverlay(app, player);
  assert.equal(seen.visible, true);
  assert.equal(seen.state.notes.length, 1);
  player.emit("iina.plugin-overlay-loaded");
  assert.equal(readOverlay(app, player).visible, true);
});

test("going to another video and back doesn't make the pause ours again", () => {
  const { player, panel } = start({ position: 100 });
  player.press("Ctrl+n");
  panel.type({ title: "Under" });
  player.open("/Videos/Other.mp4", { paused: true });
  player.open(HALF_GUARD, { paused: true });
  assert.equal(panel.receive().editor.canResume, false);
  panel.save({ title: "Underhook" });
  assert.equal(player.paused, true);
});

test("editing another note doesn't replace text being written", () => {
  const { player, panel } = start({ position: 10 });
  player.press("Ctrl+m");
  const [{ id }] = panel.receive().notes;
  player.position = 50;
  player.press("Ctrl+n");
  panel.type({ title: "Half written" });
  panel.send("edit", id);
  assert.deepEqual([panel.state.editor.seconds, panel.state.editor.values.title], [50, "Half written"]);
  assert.match(panel.state.notice.text, /open note first/);
});

test("deleting the note that is being edited closes the editor", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  const [{ id }] = panel.receive().notes;
  panel.send("edit", id);
  panel.send("delete", id);
  assert.equal(panel.state.editor, null);
  assert.equal(saved(app).length, 0);
});

test("an answer from an editor that was replaced is ignored", () => {
  const { app, player, panel } = start({ position: 10 });
  player.press("Ctrl+n");
  const { token } = panel.receive().editor;
  player.position = 50;
  player.press("Ctrl+n");
  panel.send("save", { token, title: "Old editor", description: "", category: "", resume: true });
  assert.equal(app.disk.preferences, null);
  assert.equal(panel.state.editor.seconds, 50);
});

test("closing the window leaves a note that was only opened as it was", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+n");
  panel.save({ title: "Entry" });
  const before = app.disk.preferences;
  panel.send("edit", panel.state.notes[0].id);
  player.closeWindow();
  assert.equal(app.disk.preferences, before);
});

test("undo is only for the video that is open", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  panel.send("delete", panel.receive().notes[0].id);
  player.open("/Videos/Other.mp4");
  assert.equal(panel.receive().notice, null);
  panel.send("undo");
  assert.equal(saved(app).length, 0);
});

test("a video is not paused for a note that couldn't be saved", () => {
  const { app, player, panel } = start();
  app.memory.library = "{broken";
  player.press("Ctrl+n");
  assert.equal(player.paused, false);
  assert.equal(panel.receive().editor, null);
  assert.match(panel.state.notice.text, /problem below/);
});

test("the menu is not refreshed while a window closes", () => {
  const { player } = start();
  let refreshes = 0;
  player.iina.menu.forceUpdate = () => { refreshes += 1; };
  player.closeWindow();
  assert.equal(refreshes, 0);
  player.open(HALF_GUARD);
  assert.equal(refreshes, 1);
});

test("an unexpected failure is shown and logged, and changes nothing", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  const before = app.disk.preferences;
  player.iina.core.seekTo = () => { throw new TypeError("simulated"); };
  panel.send("jump", panel.receive().notes[0].id);
  assert.match(panel.state.notice.text, /nothing was changed/);
  assert.ok(app.log.includes("Unexpected TypeError: simulated"));
  assert.equal(app.disk.preferences, before);
});

test("notes reach the disk before the plugin is updated, and the update finds them", () => {
  const { app, player } = start({ position: 12 });
  player.press("Ctrl+m");
  // Installing a package drops the running plugin without any event. The new one starts from the disk.
  app.launch();
  const updated = app.openPlayer({ windowLoaded: true, media: HALF_GUARD });
  assert.equal(connectPanel(updated).state.notes.length, 1);
  assert.equal(saved(app)[0].timestampSeconds, 12);
});

/** Saves a marker at each time and leaves playback at the last one. */
function markAt(player, ...times) {
  times.forEach((seconds) => { player.position = seconds; player.press("Ctrl+m"); });
}

test("the shortcuts go to the next and the previous note", () => {
  const { player } = start({ duration: 600 });
  markAt(player, 10, 20, 30);
  player.osd.length = 0;
  player.position = 0;
  const landed = () => player.emit("mpv.playback-restart");
  ["Ctrl+k", "Ctrl+k", "Ctrl+k", "Ctrl+k", "Ctrl+j", "Ctrl+j", "Ctrl+j"].forEach((keys) => { player.press(keys); landed(); });
  assert.deepEqual(player.seeks, [10, 20, 30, 20, 10]);
  assert.deepEqual(player.osd, ["1 of 3: 00:10 Marker", "2 of 3: 00:20 Marker", "3 of 3: 00:30 Marker", "No later notes",
    "2 of 3: 00:20 Marker", "1 of 3: 00:10 Marker", "No earlier notes"]);
  assert.equal(player.paused, false, "playback is left as it was");
});

test("previous repeats a note that playback passed, and goes further back right after a jump", () => {
  const { player } = start({ duration: 600 });
  markAt(player, 10, 20);
  player.position = 24;
  player.press("Ctrl+j");
  player.emit("mpv.playback-restart");
  player.position = 21.5;
  player.press("Ctrl+j");
  player.emit("mpv.playback-restart");
  player.position = 19;
  player.press("Ctrl+j");
  assert.deepEqual(player.seeks, [20, 10, 10]);
});

test("quick presses don't wait for each jump to land", () => {
  const { player } = start({ duration: 600 });
  markAt(player, 10, 20, 30);
  player.position = 0;
  player.iina.core.seekTo = (seconds) => player.seeks.push(seconds);
  ["Ctrl+k", "Ctrl+k", "Ctrl+k", "Ctrl+j"].forEach((keys) => player.press(keys));
  assert.deepEqual(player.seeks, [10, 20, 30, 20]);
});

test("notes at the same moment are all visited, and a jump that lands slightly off doesn't repeat one", () => {
  const { player, panel } = start({ duration: 600 });
  markAt(player, 10, 10, 20);
  player.position = 0;
  for (let i = 0; i < 3; i += 1) {
    player.press("Ctrl+k");
    player.position -= 0.04;
    player.emit("mpv.playback-restart");
  }
  assert.deepEqual(player.seeks, [10, 10, 20]);
  // A click in the list counts as being there too.
  panel.send("jump", panel.receive().notes[1].id);
  player.emit("mpv.playback-restart");
  player.press("Ctrl+k");
  assert.deepEqual(player.seeks.slice(-1), [20]);
});

test("moving between notes stays inside the open video", () => {
  const { player, panel } = start({ duration: 600 });
  markAt(player, 10, 500);
  player.press("Ctrl+j");
  player.open("/Videos/Other.mp4");
  player.press("Ctrl+k");
  assert.equal(player.osd.pop(), "No later notes");
  player.open(HALF_GUARD, { duration: 100, position: 50 });
  panel.send("step", 1);
  assert.equal(player.seeks.pop(), 100, "a note beyond the end goes to the end");
});

test("the message shortens a long title", () => {
  const { player, panel } = start();
  player.press("Ctrl+n");
  panel.save({ title: "🥋".repeat(70) });
  player.position = 0;
  player.press("Ctrl+k");
  assert.equal(player.osd.pop(), `1 of 1: 04:21 ${"🥋".repeat(60)}…`);
});

test("notes can be placed a few seconds before the key press, and the choice is remembered", () => {
  const { app, player, panel } = start({ position: 100 });
  assert.equal(panel.state.markEarlier, 0, "off unless the user asks for it");
  panel.send("mark-earlier", 4);
  assert.equal(panel.state.markEarlier, 0, "only the offered values are accepted");
  panel.send("mark-earlier", 3);
  player.press("Ctrl+m");
  assert.equal(player.osd.pop(), "Marker saved at 01:37");
  player.position = 200;
  player.press("Ctrl+n");
  assert.equal(panel.receive().editor.seconds, 197);
  panel.save({ title: "a" });
  player.position = 1;
  player.press("Ctrl+m");
  assert.deepEqual(saved(app).map((note) => note.timestampSeconds), [97, 197, 0]);
  app.quit();
  const reopened = app.openPlayer();
  reopened.open(HALF_GUARD);
  assert.equal(connectPanel(reopened).state.markEarlier, 3);
});

test("tags are saved, edited and written the way they were the first time", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+n");
  panel.save({ title: "One", tags: "Half Guard, #sweep" });
  player.press("Ctrl+n");
  panel.save({ title: "Two", tags: "half guard, SWEEP, new" });
  assert.deepEqual(saved(app).map((note) => note.tags), [["Half Guard", "sweep"], ["Half Guard", "sweep", "new"]]);
  assert.deepEqual(panel.state.tags, ["Half Guard", "sweep", "new"]);
  panel.send("edit", saved(app)[1].id);
  assert.equal(panel.state.editor.values.tags, "Half Guard, sweep, new");
  panel.save({ tags: "NEW" });
  assert.deepEqual(saved(app)[1].tags, ["NEW"], "the spelling of a tag can be changed where it is the only one");
  player.press("Ctrl+n");
  panel.type({ title: "Unsaved", tags: "a, b" });
  player.closeWindow();
  assert.deepEqual(saved(app)[2].tags, ["a", "b"], "text left in the editor keeps its tags too");
});

test("too many tags are refused without losing the text", () => {
  const { app, player, panel } = start();
  const tags = "1,2,3,4,5,6,7,8,9,10,11";
  player.press("Ctrl+n");
  panel.type({ title: "x", tags: "a" });
  panel.type({ title: "xy", tags });
  panel.save({ title: "xy", tags });
  assert.match(panel.state.notice.text, /up to 10 tags/);
  assert.equal(app.disk.preferences, null);
  player.closeWindow();
  assert.deepEqual(saved(app).map((note) => [note.title, note.tags]), [["xy", ["a"]]]);
});

const OTHER = "/Videos/Volume 1/Passing.mp4";

/** Two videos with one note each. The one that is open is HALF_GUARD. */
function startWithTwo() {
  const context = start({ position: 40 });
  context.player.press("Ctrl+m");
  context.player.open(OTHER, { position: 70 });
  context.player.press("Ctrl+m");
  context.player.open(HALF_GUARD);
  context.otherId = saved(context.app)[1].id;
  context.panel.receive();
  return context;
}

test("the library lists every video and opens the notes of one at a time", () => {
  const { player, panel, otherId } = startWithTwo();
  assert.equal(panel.state.library, null, "it is only worked out while it is in view");
  panel.send("library", { text: "", filter: "" });
  assert.deepEqual(panel.state.library.videos.map((video) => [video.name, video.folder, video.current, video.notes.length]),
    [["Passing.mp4", "Volume 1", false, 0], ["Half Guard.mp4", "Volume 1", true, 0]]);
  panel.send("library-video", otherId);
  assert.deepEqual(panel.state.library.videos.map((video) => video.notes.length), [1, 0]);
  panel.send("library-video", otherId);
  assert.deepEqual(panel.state.library.videos.map((video) => video.notes.length), [0, 0]);
  panel.send("library", { text: "passing", filter: "" });
  assert.deepEqual(panel.state.library.videos.map((video) => video.name), ["Passing.mp4"]);
  player.open("https://example.test/live");
  assert.equal(panel.receive().library.videos.length, 1, "it works with a stream open too");
  panel.send("ready");
  assert.equal(panel.state.library, null, "a panel that loads again starts with the open video");
  panel.send("library", { text: "", filter: "" });
  panel.send("library", null);
  assert.equal(panel.state.library, null);
});

test("a note of another video in the playlist opens it at that moment", () => {
  const { player, panel, otherId } = startWithTwo();
  player.playlist = ["https://example.test/a.mp4", HALF_GUARD, OTHER];
  player.osd.length = 0;
  panel.send("go", otherId);
  assert.equal(player.media.path, OTHER);
  assert.deepEqual(player.seeks, [70]);
  assert.deepEqual(player.osd, ["1 of 1: 01:10 Marker"]);
  assert.equal(panel.state.notice, null);
  player.open(OTHER);
  assert.equal(player.seeks.length, 1, "only once");
});

test("a note of a video that isn't in the playlist waits for it, in any window", () => {
  const { app, player, panel, otherId } = startWithTwo();
  panel.send("go", otherId);
  assert.equal(player.media.path, HALF_GUARD);
  assert.equal(panel.state.notice.text, "Open Passing.mp4, in Volume 1, and it will go to 01:10.");
  player.open("/Videos/Another.mp4");
  assert.deepEqual(player.seeks, [], "other videos are left alone");
  const second = app.openPlayer();
  second.open(OTHER);
  assert.deepEqual(second.seeks, [70]);
  player.open(OTHER);
  assert.deepEqual(player.seeks, []);
});

test("a note stops waiting after a while, or if it is deleted", () => {
  const { app, player, panel, otherId } = startWithTwo();
  panel.send("go", otherId);
  const [id] = app.memory.goTo.split(" ");
  app.memory.goTo = `${id} ${Date.now() - 11 * 60 * 1000}`;
  player.open(OTHER);
  assert.deepEqual([player.seeks, app.memory.goTo], [[], ""]);
  player.open(HALF_GUARD);
  panel.send("go", otherId);
  panel.send("delete", otherId);
  player.open(OTHER);
  assert.deepEqual([player.seeks, app.memory.goTo], [[], ""]);
});

test("the library goes straight to a note of the open video", () => {
  const { app, player, panel } = startWithTwo();
  panel.send("go", saved(app)[0].id);
  assert.deepEqual(player.seeks, [40]);
  assert.equal(app.memory.goTo, undefined);
});

test("notes follow a file that was moved, when the user says so, and can go back", () => {
  const { app, player, panel } = start({ size: 9000 });
  player.press("Ctrl+m");
  player.position = 500;
  player.press("Ctrl+m");
  player.open("/Archive/hg.mp4", { size: 9000 });
  const { moved } = panel.receive();
  assert.deepEqual([moved.name, moved.folder, moved.count, moved.sure], ["Half Guard.mp4", "Volume 1", 2, true]);
  assert.equal(panel.state.notes.length, 0, "nothing moves by itself");
  panel.send("bring", moved.id);
  assert.equal(panel.state.notes.length, 2);
  assert.equal(panel.state.moved, null);
  assert.equal(panel.state.notice.canUndo, true);
  panel.send("undo");
  assert.deepEqual([panel.state.notes.length, panel.state.moved.count], [0, 2]);
  panel.send("decline", moved.id);
  assert.equal(panel.state.moved, null);
  app.quit();
  const reopened = app.openPlayer();
  reopened.open("/Archive/hg.mp4", { size: 9000 });
  assert.equal(connectPanel(reopened).state.moved, null, "the answer is remembered");
});

test("another video with the same name never gets offered the notes", () => {
  const { player, panel } = start({ size: 9000 });
  player.press("Ctrl+m");
  player.open("/Videos/Volume 2/Half Guard.mp4", { size: 9001 });
  assert.equal(panel.receive().moved, null);
  player.open("/Videos/Volume 2/Half Guard.mp4", { size: 9000, duration: 1200 });
  assert.equal(panel.receive().moved, null);
});

test("notes from earlier versions learn what their video looks like when it is opened", () => {
  const { app, player, panel } = start({ size: 0, duration: null });
  player.position = 10;
  player.press("Ctrl+m");
  const facts = () => JSON.parse(app.memory.library).videos[HALF_GUARD];
  assert.deepEqual(facts(), {});
  player.open("/Moved/Half Guard.mp4", { size: 9000 });
  assert.equal(panel.receive().moved.sure, false, "only the name is known");
  player.open(HALF_GUARD, { size: 9000 });
  assert.deepEqual(facts(), { size: 9000, duration: 3300 });
  player.open("/Moved/Other name.mp4", { size: 9000 });
  assert.equal(panel.receive().moved.sure, true);
});

test("the notes of any video can be moved to the open one by hand", () => {
  const { app, player, panel, otherId } = startWithTwo();
  player.press("Ctrl+n");
  panel.type({ title: "Half written" });
  panel.send("bring", otherId);
  assert.match(panel.state.notice.text, /open note first/, "text being written goes first");
  panel.send("cancel", { token: panel.state.editor.token, resume: false });
  panel.send("bring", otherId);
  assert.equal(panel.state.notes.length, 2);
  assert.equal(saved(app).every((note) => note.mediaKey === HALF_GUARD), true);
  player.open("https://example.test/live");
  panel.send("bring", otherId);
  assert.equal(saved(app).every((note) => note.mediaKey === HALF_GUARD), true, "a stream can't have notes");
});

test("the panel never gets a path, not even in the library or about a moved file", () => {
  const { player, panel } = start({ size: 9000 });
  player.press("Ctrl+m");
  player.open("/Archive/Private/hg.mp4", { size: 9000 });
  panel.send("library", { text: "", filter: "" });
  const [{ id }] = panel.state.library.videos;
  panel.send("library-video", id);
  const sent = JSON.stringify(panel.state);
  ["/Videos", "/Archive", "Volume 1/"].forEach((part) => assert.ok(!sent.includes(part), part));
});

test("opening a video writes nothing unless its notes learn something", () => {
  const { app, player } = start({ size: 9000 });
  assert.equal(app.disk.preferences, null);
  player.press("Ctrl+m");
  const before = app.disk.preferences;
  player.open("/Videos/Other.mp4", { size: 1 });
  player.open(HALF_GUARD, { size: 9000 });
  assert.equal(app.disk.preferences, before);
});

test("a full session logs no unexpected errors", () => {
  const { app, player, panel } = start();
  player.press("Ctrl+m");
  player.press("Ctrl+n");
  panel.save({ title: "a" });
  player.choose("Show Notes Panel");
  player.closeWindow();
  assert.deepEqual(app.log.filter((line) => !line.startsWith("file.write @data/")), []);
});
