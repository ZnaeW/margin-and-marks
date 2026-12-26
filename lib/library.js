// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Looks at the notes of every video at once: the list of videos, the search
 * across them, and the notes that may belong to a video that was moved.
 * Pure functions, no IINA APIs.
 */
const { foldText, queryWords, noteMatches } = require("./common.js");
const { describeMedia } = require("./media.js");
const { storedTags } = require("./validation.js");

/** More than anyone reads in a narrow panel. Searching gets to the rest. */
const SHOWN = { videos: 200, notes: 200 };
/** Two copies of a file have the same length. This only allows for rounding. */
const SAME_DURATION_SECONDS = 0.5;

/** A note reduced to what the pages draw. File paths stay out. */
function toDraw(note) {
  return {
    id: note.id,
    seconds: note.timestampSeconds,
    title: note.title,
    description: note.description,
    category: note.category,
    tags: storedTags(note),
  };
}

const byTime = (a, b) => a.timestampSeconds - b.timestampSeconds || (a.createdAt < b.createdAt ? -1 : 1);

/** One entry per video, the most recently used first. */
function groupByVideo(notes) {
  const groups = new Map();
  notes.forEach((note, index) => {
    let group = groups.get(note.mediaKey);
    if (!group) {
      group = { key: note.mediaKey, name: describeMedia(note.mediaKey).name, latest: "", notes: [] };
      groups.set(note.mediaKey, group);
    }
    group.notes.push(note);
    if (note.updatedAt > group.latest) group.latest = note.updatedAt;
    group.last = index;
  });
  return [...groups.values()].sort((a, b) => (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : b.last - a.last));
}

/** The name of the folder a video is in. Enough to tell two files apart, and all the panel gets of a path. */
function folderOf(key) {
  return key.split("/").slice(-2, -1)[0] || "/";
}

/** Every tag in use, the most used first. Spellings that only differ in case or accents count as one. */
function collectTags(notes) {
  const tags = new Map();
  notes.forEach((note) => storedTags(note).forEach((name) => {
    const entry = tags.get(foldText(name)) || { name, count: 0 };
    entry.count += 1;
    tags.set(foldText(name), entry);
  }));
  return [...tags.values()].sort((a, b) => b.count - a.count || (foldText(a.name) < foldText(b.name) ? -1 : 1)).map((tag) => tag.name);
}

/**
 * What the panel shows of the library. Without a search, the notes of one video at
 * most (`openKey`). With one, every note that matches, under its video.
 */
function viewLibrary(groups, { text, filter, openKey }, currentKey, categoryName) {
  const words = queryWords(text);
  const searching = words.length > 0 || filter !== "";
  let room = SHOWN.notes;
  let more = false;
  const videos = [];
  groups.forEach((group) => {
    const open = searching || group.key === openKey;
    const found = searching
      ? group.notes.filter((note) => noteMatches(toDraw(note), words, filter, `${categoryName(note.category)}\n${group.name}`))
      : group.notes;
    if (found.length === 0) return;
    if (videos.length >= SHOWN.videos || (open && room === 0)) {
      more = true;
      return;
    }
    const shown = open ? found.slice().sort(byTime).slice(0, room) : [];
    room -= shown.length;
    if (open && shown.length < found.length) more = true;
    videos.push({
      id: group.notes[0].id,
      name: group.name,
      folder: folderOf(group.key),
      count: found.length,
      open,
      current: group.key === currentKey,
      notes: shown.map(toDraw),
    });
  });
  return { searching, more, videos };
}

/**
 * Notes saved for another path that seem to belong to the open video, or null.
 *
 * `facts` has the size and duration that each video had. If they match, it is the
 * same file somewhere else (`sure`). If they are known and differ, it is another
 * video, even with the same name: courses are full of files called "01.mp4". Only
 * notes from before those facts were kept are offered by name alone.
 */
function findMoved(groups, facts, current) {
  const hasNotes = groups.some((group) => group.key === current.key);
  let byName = null;
  for (const group of groups) {
    const before = facts[group.key] || {};
    if (group.key === current.key || (before.notAt || []).includes(current.key)) continue;
    const sizes = Boolean(before.size && current.size);
    const durations = Boolean(before.duration && current.duration);
    const differs = (sizes && before.size !== current.size) ||
      (durations && Math.abs(before.duration - current.duration) > SAME_DURATION_SECONDS);
    if (differs) continue;
    if (sizes && durations) return { group, sure: true };
    if (!byName && !hasNotes && group.name === describeMedia(current.key).name) byName = { group, sure: false };
  }
  return byName;
}

module.exports = { SHOWN, toDraw, byTime, groupByVideo, folderOf, collectTags, viewLibrary, findMoved };
