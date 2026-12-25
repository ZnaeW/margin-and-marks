// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Keeps the notes. No UI and no player logic.
 *
 * The library is one JSON string in the plugin's preferences. IINA doesn't tell
 * plugins when writing preferences fails, and it treats an unreadable
 * preferences file as an empty one. So each save also goes to a safety copy in
 * the plugin's private data folder, which reports errors and can be read back.
 *
 * Rule: data that can't be read is never overwritten without the user choosing
 * to, and even then it is set aside instead of deleted.
 */
const { isObject, isStoredNote } = require("./validation.js");

const SCHEMA_VERSION = 1;
const LIBRARY = "library";
const SET_ASIDE = "setAside";
const SAFETY_COPY = "@data/notes-safety-copy.json";
const MAX_NOTES = 20000;

class StorageError extends Error {
  constructor(code) {
    super(code);
    this.name = "StorageError";
    this.code = code;
  }
}

/**
 * JSON with every non-ASCII character escaped. IINA stores preferences as an XML
 * property list, where a single invalid character could make the file unreadable.
 */
function toAsciiJson(value) {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`
  );
}

function emptyLibrary(revision) {
  return { schemaVersion: SCHEMA_VERSION, revision, notes: [], unreadable: [] };
}

/** Returns { state } where state is "empty", "ok", "damaged" or "newer"; "ok" adds { library }. */
function parseLibrary(raw) {
  if (raw === "" || raw === undefined || raw === null) return { state: "empty" };
  let data;
  try {
    data = JSON.parse(raw);
  } catch (_) {
    return { state: "damaged" };
  }
  if (!isObject(data) || !Number.isInteger(data.schemaVersion)) return { state: "damaged" };
  if (data.schemaVersion > SCHEMA_VERSION) return { state: "newer" };
  if (data.schemaVersion < 1 || !Array.isArray(data.notes)) return { state: "damaged" };

  const library = emptyLibrary(Number.isInteger(data.revision) && data.revision > 0 ? data.revision : 0);
  if (Array.isArray(data.unreadable)) library.unreadable = data.unreadable.slice();
  const ids = new Set();
  data.notes.forEach((note) => {
    if (isStoredNote(note) && !ids.has(note.id)) {
      ids.add(note.id);
      library.notes.push(note);
    } else {
      library.unreadable.push(note);
    }
  });
  return { state: "ok", library };
}

/**
 * @param api  IINA's `preferences` and `file` modules, plus `now()` returning a Date.
 */
function createStorage({ preferences, file, now }) {
  let cache = null;
  let copyIsCurrent = true;
  let counter = 0;

  /** `raw` is null when there is a copy but IINA can't read it, which is not the same as having none. */
  function readSafetyCopy() {
    let found = false;
    try {
      found = file.exists(SAFETY_COPY);
      const raw = found ? file.read(SAFETY_COPY, {}) : "";
      if (typeof raw === "string") return Object.assign({ raw }, parseLibrary(raw));
    } catch (_) {
      // Handled below, like a read that returns nothing.
    }
    return found ? { state: "damaged", raw: null } : { state: "empty", raw: "" };
  }

  function writeSafetyCopy(raw) {
    try {
      file.write(SAFETY_COPY, raw);
      return file.read(SAFETY_COPY, {}) === raw;
    } catch (_) {
      return false;
    }
  }

  function save(library) {
    const next = Object.assign({}, library, { revision: library.revision + 1 });
    const raw = toAsciiJson(next);
    preferences.set(LIBRARY, raw);
    if (preferences.get(LIBRARY) !== raw) throw new StorageError("save-failed");
    preferences.sync();
    copyIsCurrent = writeSafetyCopy(raw);
    cache = { raw, library: next, problem: null };
    return cache;
  }

  /**
   * Returns the current { library, problem }. Every window shares the same
   * preferences, so this re-reads them whenever another window has saved.
   */
  function load() {
    const raw = preferences.get(LIBRARY);
    if (cache && cache.raw === raw) return cache;

    const main = parseLibrary(raw);
    const copy = readSafetyCopy();
    const copyCount = copy.state === "ok" ? copy.library.notes.length : 0;
    let library = null;
    let problem = null;

    if (main.state === "newer" || copy.state === "newer") {
      problem = { code: "newer", restorable: 0 };
    } else if (main.state === "damaged") {
      problem = { code: "damaged", restorable: copyCount };
    } else if (main.state === "ok") {
      // The copy is ahead only when the last preferences write never reached the disk.
      if (copy.state === "ok" && copy.library.revision > main.library.revision) return save(copy.library);
      library = main.library;
    } else if (copyCount > 0) {
      problem = { code: "missing", restorable: copyCount };
    } else if (copy.state === "damaged") {
      problem = { code: "damaged", restorable: 0 };
    } else {
      // A copy without notes still says which revision comes next. Starting again from
      // zero would let that older copy win over new notes at the next launch.
      library = copy.state === "ok" ? copy.library : emptyLibrary(0);
    }
    cache = { raw, library, problem };
    return cache;
  }

  function openLibrary() {
    const { library, problem } = load();
    if (problem) throw new StorageError("locked");
    return library;
  }

  function setAside(raw) {
    if (!raw) return;
    const previous = preferences.get(SET_ASIDE);
    let entries;
    try {
      entries = previous ? JSON.parse(previous) : [];
      if (!Array.isArray(entries)) throw new Error("not a list");
    } catch (_) {
      entries = [{ savedAt: null, data: previous }];
    }
    entries.push({ savedAt: now().toISOString(), data: raw });
    preferences.set(SET_ASIDE, toAsciiJson(entries));
  }

  /** A copy that can't be read can't be set aside with the rest, so it goes to the Trash. */
  function trashSafetyCopy() {
    try {
      file.trash(SAFETY_COPY);
    } catch (_) {
      throw new StorageError("save-failed");
    }
  }

  function createId(notes) {
    const taken = new Set(notes.map((note) => note.id));
    let id;
    do {
      counter += 1;
      id = `n${now().getTime().toString(36)}-${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    } while (taken.has(id));
    return id;
  }

  function find(library, id) {
    return library.notes.find((note) => note.id === id);
  }

  return {
    /** { problem, copyIsCurrent, unreadable } for the panel to show. */
    status() {
      const { library, problem } = load();
      return { problem, copyIsCurrent, unreadable: library ? library.unreadable.length : 0 };
    },

    /** Notes for one video, in playback order. */
    notesFor(mediaKey) {
      const { library } = load();
      if (!library) return [];
      return library.notes
        .filter((note) => note.mediaKey === mediaKey)
        .sort((a, b) => a.timestampSeconds - b.timestampSeconds || (a.createdAt < b.createdAt ? -1 : 1));
    },

    get(id) {
      const { library } = load();
      return library ? find(library, id) : undefined;
    },

    add({ mediaKey, timestampSeconds, title, description, category }) {
      const library = openLibrary();
      if (library.notes.length >= MAX_NOTES) throw new StorageError("library-full");
      const time = now().toISOString();
      const note = {
        id: createId(library.notes),
        mediaKey,
        timestampSeconds,
        title,
        description,
        category,
        createdAt: time,
        updatedAt: time,
      };
      save(Object.assign({}, library, { notes: library.notes.concat(note) }));
      return note;
    },

    update(id, { title, description, category }) {
      const library = openLibrary();
      const note = find(library, id);
      if (!note) throw new StorageError("not-found");
      const changed = Object.assign({}, note, { title, description, category, updatedAt: now().toISOString() });
      save(Object.assign({}, library, { notes: library.notes.map((other) => (other === note ? changed : other)) }));
      return changed;
    },

    /** Deletes a note and returns it, so that it can be put back. */
    remove(id) {
      const library = openLibrary();
      const note = find(library, id);
      if (!note) throw new StorageError("not-found");
      save(Object.assign({}, library, { notes: library.notes.filter((other) => other !== note) }));
      return note;
    },

    putBack(note) {
      const library = openLibrary();
      if (!find(library, note.id)) save(Object.assign({}, library, { notes: library.notes.concat(note) }));
    },

    /** Resolves a "damaged" or "missing" problem. `choice` is "restore" or "fresh". */
    repair(choice) {
      const { raw, problem } = load();
      if (!problem || problem.code === "newer") return;
      const copy = readSafetyCopy();
      if (choice === "restore" && copy.state === "ok") {
        setAside(raw);
        save(copy.library);
      } else if (choice === "fresh") {
        if (copy.raw === null) trashSafetyCopy();
        setAside(raw);
        setAside(copy.raw);
        save(emptyLibrary(copy.state === "ok" ? copy.library.revision : 0));
      }
    },
  };
}

module.exports = { createStorage, StorageError, toAsciiJson, SAFETY_COPY, MAX_NOTES };
