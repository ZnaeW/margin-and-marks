const test = require("node:test");
const assert = require("node:assert/strict");
const { createStorage, StorageError, SAFETY_COPY, MAX_NOTES } = require("../lib/storage.js");

/** Preferences and private folder, with the disk kept apart from memory as in IINA. */
function createDisk(initial) {
  const disk = Object.assign({ library: undefined, setAside: undefined, copy: undefined }, initial);
  let memory = { library: disk.library, setAside: disk.setAside };
  const api = {
    failCopy: false,
    loseCopy: false,
    failRead: false,
    failTrash: false,
    failPreferences: false,
    ignorePreferences: false,
    trash: [],
    disk,
    preferences: {
      get: (key) => (memory[key] === undefined ? "" : memory[key]),
      set: (key, value) => { if (!api.ignorePreferences) memory[key] = value; },
      sync: () => { if (!api.failPreferences) Object.assign(disk, memory); },
    },
    file: {
      exists: () => disk.copy !== undefined,
      read: () => {
        if (api.failRead) throw new Error("not UTF-8");
        return disk.copy;
      },
      write: (path, content) => {
        assert.equal(path, SAFETY_COPY);
        if (api.failCopy) throw new Error("no space left");
        if (!api.loseCopy) disk.copy = content;
      },
      trash: () => {
        if (api.failTrash) throw new Error("no Trash");
        api.trash.push(disk.copy);
        disk.copy = undefined;
      },
    },
    restart: () => { memory = { library: disk.library, setAside: disk.setAside }; return api.open(); },
    open: () => createStorage({ preferences: api.preferences, file: api.file, now: () => new Date("2026-12-25T10:30:00Z") }),
  };
  return api;
}
const draft = (extra) => Object.assign(
  { mediaKey: "/v/a.mp4", timestampSeconds: 10, title: "Elbow", description: "", category: "detail", tags: [] }, extra);
const fails = (code) => (error) => error instanceof StorageError && error.code === code;

test("notes survive a restart", () => {
  const disk = createDisk();
  const note = disk.open().add(draft({ title: "Posición del codo 🥋", description: "línea 1\nlínea 2" }));
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4"), [note]);
});

test("saved data is plain ASCII and follows the documented format", () => {
  const disk = createDisk();
  disk.open().add(draft({ title: "ñ \u2028 \ufffe 🥋" }));
  assert.match(disk.disk.library, /^[\x20-\x7e]+$/);
  const data = JSON.parse(disk.disk.library);
  assert.equal(data.schemaVersion, 1);
  assert.deepEqual(Object.keys(data.notes[0]), [
    "id", "mediaKey", "timestampSeconds", "title", "description", "category", "tags", "createdAt", "updatedAt"]);
});

test("notes are listed by video and by time", () => {
  const storage = createDisk().open();
  [30, 5, 12.5].forEach((timestampSeconds) => storage.add(draft({ timestampSeconds })));
  storage.add(draft({ mediaKey: "/other/a.mp4", timestampSeconds: 1 }));
  assert.deepEqual(storage.notesFor("/v/a.mp4").map((note) => note.timestampSeconds), [5, 12.5, 30]);
  assert.equal(storage.notesFor("/other/a.mp4").length, 1);
});

test("notes can be edited, deleted and put back", () => {
  const disk = createDisk();
  const storage = disk.open();
  const note = storage.add(draft());
  assert.equal(storage.update(note.id, { title: "New", description: "d", category: "", tags: ["x"] }).timestampSeconds, 10);
  const removed = storage.remove(note.id);
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 0);
  const reopened = disk.restart();
  reopened.putBack(removed);
  reopened.putBack(removed);
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4"), [removed]);
  assert.equal(disk.restart().status().unreadable, 0, "putting it back twice doesn't leave a duplicate behind");
  assert.throws(() => reopened.remove("missing"), fails("not-found"));
  assert.throws(() => reopened.update("missing", draft()), fails("not-found"));
});

test("two windows never overwrite each other", () => {
  const disk = createDisk();
  const [first, second] = [disk.open(), disk.open()];
  for (let i = 0; i < 20; i += 1) (i % 2 ? first : second).add(draft({ timestampSeconds: i }));
  assert.equal(first.notesFor("/v/a.mp4").length, 20);
  assert.equal(second.notesFor("/v/a.mp4").length, 20);
  const ids = first.notesFor("/v/a.mp4").map((note) => note.id);
  assert.equal(new Set(ids).size, 20);
});

for (const [name, raw] of Object.entries({
  "cut short": '{"schemaVersion":1,"notes":[{"id":"n1"',
  "not an object": "[]",
  "missing its notes": '{"schemaVersion":1}',
  "missing its version": '{"notes":[]}',
  "of the wrong type": 42,
})) {
  test(`a library that is ${name} is never overwritten by itself`, () => {
    const disk = createDisk({ library: raw });
    const storage = disk.open();
    assert.deepEqual(storage.status().problem, { code: "damaged", restorable: 0 });
    assert.throws(() => storage.add(draft()), fails("locked"));
    assert.equal(disk.disk.library, raw);
    storage.repair("fresh");
    storage.add(draft());
    assert.equal(disk.restart().notesFor("/v/a.mp4").length, 1);
    assert.equal(JSON.parse(disk.disk.setAside)[0].data, raw);
  });
}

test("a damaged library can be restored from the safety copy", () => {
  const disk = createDisk();
  disk.open().add(draft());
  disk.disk.library = "{broken";
  const storage = disk.restart();
  assert.deepEqual(storage.status().problem, { code: "damaged", restorable: 1 });
  storage.repair("restore");
  assert.equal(storage.status().problem, null);
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 1);
  assert.equal(JSON.parse(disk.disk.setAside)[0].data, "{broken");
});

test("lost preferences are noticed and can be restored", () => {
  const disk = createDisk();
  disk.open().add(draft());
  disk.disk.library = undefined;
  const storage = disk.restart();
  assert.deepEqual(storage.status().problem, { code: "missing", restorable: 1 });
  assert.throws(() => storage.add(draft()), fails("locked"));
  storage.repair("restore");
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 1);
});

test("starting over keeps the old safety copy aside", () => {
  const disk = createDisk();
  disk.open().add(draft({ title: "Old" }));
  disk.disk.library = undefined;
  const storage = disk.restart();
  storage.repair("fresh");
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 0);
  assert.match(JSON.parse(disk.disk.setAside)[0].data, /Old/);
});

test("a preferences write that never reached the disk is recovered from the safety copy", () => {
  const disk = createDisk();
  disk.open().add(draft({ title: "First" }));
  disk.failPreferences = true;
  disk.restart().add(draft({ title: "Second", timestampSeconds: 20 }));
  disk.failPreferences = false;
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4").map((note) => note.title), ["First", "Second"]);
});

test("a failed safety copy is reported and the note is still kept", () => {
  const disk = createDisk();
  const storage = disk.open();
  disk.failCopy = true;
  storage.add(draft());
  assert.equal(storage.status().copyIsCurrent, false);
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 1);
  disk.failCopy = false;
  storage.add(draft());
  assert.equal(storage.status().copyIsCurrent, true);
});

test("data from a newer version is left alone", () => {
  const raw = '{"schemaVersion":2,"notes":[]}';
  const disk = createDisk({ library: raw });
  const storage = disk.open();
  assert.equal(storage.status().problem.code, "newer");
  storage.repair("fresh");
  assert.throws(() => storage.add(draft()), fails("locked"));
  assert.equal(disk.disk.library, raw);
});

test("one bad note doesn't hide the others and is not thrown away", () => {
  const disk = createDisk();
  disk.open().add(draft());
  const data = JSON.parse(disk.disk.library);
  data.notes.push({ id: "BAD ID", secret: "keep me" }, Object.assign({}, data.notes[0]));
  disk.disk.library = JSON.stringify(data);
  const storage = disk.restart();
  assert.equal(storage.notesFor("/v/a.mp4").length, 1);
  assert.equal(storage.status().unreadable, 2);
  storage.add(draft({ timestampSeconds: 99 }));
  assert.match(disk.disk.library, /keep me/);
  assert.equal(disk.restart().status().unreadable, 2);
});

test("the library has a size limit that is reported", () => {
  const disk = createDisk();
  disk.open().add(draft());
  const data = JSON.parse(disk.disk.library);
  data.notes = Array.from({ length: MAX_NOTES }, (_, i) => Object.assign({}, data.notes[0], { id: `n${i}` }));
  disk.disk.library = JSON.stringify(data);
  assert.throws(() => disk.restart().add(draft()), fails("library-full"));
});

test("notes at the same moment keep the order in which they were written", () => {
  const disk = createDisk();
  disk.open().add(draft({ title: "First" }));
  const data = JSON.parse(disk.disk.library);
  const later = Object.assign({}, data.notes[0], { id: "n2", title: "Second", createdAt: "2026-12-25T10:31:00.000Z" });
  data.notes.unshift(later);
  disk.disk.library = JSON.stringify(data);
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4").map((note) => note.title), ["First", "Second"]);
});

test("a change that IINA doesn't keep is an error, not a success", () => {
  const disk = createDisk();
  const storage = disk.open();
  disk.ignorePreferences = true;
  assert.throws(() => storage.add(draft()), fails("save-failed"));
  disk.ignorePreferences = false;
  assert.equal(storage.notesFor("/v/a.mp4").length, 0);
});

test("a safety copy that was written but isn't there counts as failed", () => {
  const disk = createDisk();
  disk.loseCopy = true;
  const storage = disk.open();
  storage.add(draft());
  assert.equal(storage.status().copyIsCurrent, false);
});

test("without preferences, a safety copy that makes no sense is not overwritten", () => {
  const disk = createDisk({ copy: "{broken" });
  const storage = disk.open();
  assert.deepEqual(storage.status().problem, { code: "damaged", restorable: 0 });
  assert.throws(() => storage.add(draft()), fails("locked"));
  assert.equal(disk.disk.copy, "{broken");
  storage.repair("fresh");
  assert.equal(JSON.parse(disk.disk.setAside)[0].data, "{broken");
});

test("without preferences, a safety copy that IINA can't read is not overwritten", () => {
  const disk = createDisk({ copy: "bytes that are not text" });
  disk.failRead = true;
  const storage = disk.open();
  assert.deepEqual(storage.status().problem, { code: "damaged", restorable: 0 });
  assert.throws(() => storage.add(draft()), fails("locked"));
  storage.repair("restore");
  assert.ok(storage.status().problem, "there is nothing to restore");
  assert.equal(disk.disk.copy, "bytes that are not text");

  disk.failTrash = true;
  assert.throws(() => storage.repair("fresh"), fails("save-failed"));
  assert.equal(disk.disk.copy, "bytes that are not text", "it stays if it can't be moved");

  disk.failTrash = false;
  storage.repair("fresh");
  disk.failRead = false;
  assert.deepEqual(disk.trash, ["bytes that are not text"]);
  storage.add(draft());
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 1);
});

test("a safety copy from a newer version is left alone too", () => {
  const disk = createDisk();
  disk.open().add(draft());
  const newer = '{"schemaVersion":2,"notes":[]}';
  disk.disk.copy = newer;
  const storage = disk.restart();
  assert.equal(storage.status().problem.code, "newer");
  assert.throws(() => storage.add(draft()), fails("locked"));
  assert.equal(disk.disk.copy, newer);
});

test("an old safety copy never wins over notes written after starting over", () => {
  const disk = createDisk();
  const first = disk.open();
  for (let i = 0; i < 5; i += 1) first.add(draft({ title: "Old", timestampSeconds: i }));
  disk.disk.library = undefined;
  const storage = disk.restart();
  storage.repair("fresh");
  disk.disk.copy = JSON.stringify(Object.assign(JSON.parse(disk.disk.copy), { revision: 5 }));
  disk.failCopy = true;
  storage.add(draft({ title: "New" }));
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4").map((note) => note.title), ["New"]);
});

test("an old safety copy without notes never wins over new notes", () => {
  const disk = createDisk();
  const first = disk.open();
  first.remove(first.add(draft({ title: "Old" })).id);
  disk.disk.library = undefined;
  const storage = disk.restart();
  assert.equal(storage.status().problem, null, "there is nothing to restore");
  disk.failCopy = true;
  storage.add(draft({ title: "New" }));
  assert.deepEqual(disk.restart().notesFor("/v/a.mp4").map((note) => note.title), ["New"]);
});

test("data already set aside is kept when more is added, even if it can't be read", () => {
  const disk = createDisk({ library: "{broken", setAside: "{also broken" });
  disk.open().repair("fresh");
  assert.deepEqual(JSON.parse(disk.disk.setAside).map((entry) => entry.data), ["{also broken", "{broken"]);
});

test("a backup of both files can be put back, and with only one of them the most recent wins", () => {
  const disk = createDisk();
  const storage = disk.open();
  storage.add(draft({ title: "First" }));
  const backup = Object.assign({}, disk.disk);
  storage.add(draft({ title: "Second", timestampSeconds: 20 }));
  const titles = () => disk.restart().notesFor("/v/a.mp4").map((note) => note.title);
  const now = Object.assign({}, disk.disk);

  Object.assign(disk.disk, backup);
  assert.deepEqual(titles(), ["First"]);
  Object.assign(disk.disk, now, { library: backup.library });
  assert.deepEqual(titles(), ["First", "Second"]);
  Object.assign(disk.disk, now, { copy: backup.copy });
  assert.deepEqual(titles(), ["First", "Second"]);
});

const FACTS = { size: 5000, duration: 600 };

test("the size and duration of a video are kept with its notes, and leave with the last one", () => {
  const disk = createDisk();
  const storage = disk.open();
  const note = storage.add(draft(), FACTS);
  assert.deepEqual(disk.restart().overview().facts, { "/v/a.mp4": FACTS });
  const before = disk.disk.library;
  storage.describeVideo("/v/a.mp4", { size: 5000, duration: 600.04 });
  storage.describeVideo("/v/a.mp4", { size: 0, duration: null });
  storage.describeVideo("/v/without-notes.mp4", FACTS);
  assert.equal(disk.disk.library, before, "nothing new, nothing written");
  storage.describeVideo("/v/a.mp4", { size: 7000, duration: 700 });
  assert.deepEqual(storage.overview().facts["/v/a.mp4"], { size: 7000, duration: 700 });
  storage.remove(note.id);
  assert.ok(!disk.disk.library.includes("/v/a.mp4"), "the path of a video without notes isn't kept");
});

test("all the notes of a video can be moved, and moved back, without touching others", () => {
  const disk = createDisk();
  const storage = disk.open();
  [1, 2].forEach((timestampSeconds) => storage.add(draft({ timestampSeconds }), FACTS));
  const own = storage.add(draft({ mediaKey: "/w/b.mp4", title: "Own" }));
  const moved = storage.moveNotes("/v/a.mp4", "/w/b.mp4");
  assert.equal(disk.restart().notesFor("/w/b.mp4").length, 3);
  assert.equal(disk.restart().notesFor("/v/a.mp4").length, 0);
  storage.undoMove(moved);
  const after = disk.restart();
  assert.deepEqual(after.notesFor("/w/b.mp4").map((note) => note.id), [own.id]);
  assert.equal(after.notesFor("/v/a.mp4").length, 2);
  assert.deepEqual(after.overview().facts["/v/a.mp4"], FACTS);
  assert.throws(() => storage.moveNotes("/v/none.mp4", "/v/a.mp4"), fails("not-found"));
});

test("notes from before tags work, and older versions can still read the new ones", () => {
  const disk = createDisk();
  disk.open().add(draft({ tags: ["sweep"] }), FACTS);
  const data = JSON.parse(disk.disk.library);
  assert.equal(data.schemaVersion, 1, "0.3.0 refuses any other number");
  delete data.notes[0].tags;
  delete data.videos;
  data.notes.push(Object.assign({}, data.notes[0], { id: "n2", tags: "not a list" }));
  disk.disk.library = JSON.stringify(data);
  const storage = disk.restart();
  assert.deepEqual([storage.status().unreadable, storage.overview().total, storage.overview().tags], [0, 2, []]);
  storage.update("n2", { title: "", description: "", category: "", tags: ["elbow"] });
  assert.deepEqual(disk.restart().overview().tags, ["elbow"]);
});

test("damaged facts about a video are dropped and its notes are kept", () => {
  const disk = createDisk();
  disk.open().add(draft(), FACTS);
  const data = JSON.parse(disk.disk.library);
  data.videos = { "/v/a.mp4": { size: "big", duration: -1, notAt: [5, "/w/c.mp4"] }, "/v/b.mp4": 7 };
  disk.disk.library = JSON.stringify(data);
  const storage = disk.restart();
  assert.deepEqual(storage.overview().facts, { "/v/a.mp4": { notAt: ["/w/c.mp4"] } });
  assert.equal(storage.notesFor("/v/a.mp4").length, 1);
});
