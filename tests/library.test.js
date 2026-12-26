const test = require("node:test");
const assert = require("node:assert/strict");
const { LIMITS, foldText, queryWords, noteMatches } = require("../lib/common.js");
const { SHOWN, groupByVideo, collectTags, viewLibrary, findMoved } = require("../lib/library.js");
const { readFields, readQuery, splitTags } = require("../lib/validation.js");

let count = 0;
const note = (mediaKey, extra) => {
  count += 1;
  const time = new Date(Date.UTC(2026, 0, 1, 0, 0, count)).toISOString();
  return Object.assign({ id: `n${count}`, mediaKey, timestampSeconds: count, title: "", description: "", category: "", tags: [], createdAt: time, updatedAt: time }, extra);
};
const matches = (extra, text, filter = "", more = "") =>
  noteMatches(Object.assign({ title: "", description: "", category: "", tags: [] }, extra), queryWords(text), filter, more);

test("search ignores case, accents and the order of the words, and looks everywhere", () => {
  assert.equal(foldText("Técnica ÑANDÚ"), "tecnica nandu");
  const full = { title: "Técnica de codo", description: "Keep it\nin", tags: ["half guard"] };
  ["", "CODO tecnica", "keep in", "#half", "guard codo", "detail"].forEach((text) => assert.ok(matches(full, text, "", "Detail"), text));
  ["codo hip", "codos"].forEach((text) => assert.ok(!matches(full, text), text));
});

test("filters take one type or one tag, together with the words", () => {
  const full = { title: "Entry", category: "detail", tags: ["Half Guard", "sweep"] };
  assert.ok(matches(full, "", "type:detail"));
  assert.ok(!matches(full, "", "type:concept"));
  assert.ok(matches(full, "entry", "tag:half guard"));
  assert.ok(!matches(full, "", "tag:half"), "a tag is a whole tag");
  assert.ok(!matches(full, "exit", "tag:sweep"));
});

test("tags are split, cleaned and never repeated", () => {
  assert.deepEqual(splitTags(" Sweep, #half   guard ,, sweep,SWÉEP, ñ "), ["Sweep", "half guard", "ñ"]);
  assert.deepEqual(splitTags(" , #,"), []);
  const read = (tags) => readFields({ title: "", description: "", category: "", tags });
  assert.deepEqual(read("a, b").fields.tags, ["a", "b"]);
  assert.equal(read("x".repeat(LIMITS.tag + 1)).error, "too-long");
  assert.equal(read(Array.from({ length: LIMITS.tags + 1 }, (_, i) => `t${i}`).join(",")).error, "too-many-tags");
  assert.equal(read(["a"]).error, "unexpected");
});

test("a malformed search is refused", () => {
  assert.deepEqual(readQuery({ text: "a", filter: "tag:b", other: 1 }), { text: "a", filter: "tag:b" });
  [null, "x", {}, { text: 1, filter: "" }, { text: "", filter: "path:/a" }, { text: "x".repeat(LIMITS.search + 1), filter: "" }]
    .forEach((bad) => assert.equal(readQuery(bad), null));
});

test("tags are listed by use, with one spelling for each", () => {
  assert.deepEqual(collectTags([note("/a", { tags: ["Elbow"] }), note("/a", { tags: ["sweep"] }), note("/b", { tags: ["SWEEP", "Elbów", 7] }),
    note("/b", { tags: ["sweep"] }), note("/b", { tags: undefined })]), ["sweep", "Elbow"]);
});

test("videos are listed from the most recently used, without their paths", () => {
  const groups = groupByVideo([note("/x/One/01.mp4"), note("/x/Two/01.mp4"), note("/x/One/01.mp4", { timestampSeconds: 0 })]);
  const view = viewLibrary(groups, { text: "", filter: "", openKey: "/x/One/01.mp4" }, "/x/Two/01.mp4", () => "");
  assert.deepEqual(view.videos.map((video) => [video.name, video.folder, video.count, video.open, video.current, video.notes.length]),
    [["01.mp4", "One", 2, true, false, 2], ["01.mp4", "Two", 1, false, true, 0]]);
  assert.deepEqual(view.videos[0].notes.map((item) => item.seconds)[0], 0, "in playback order");
  assert.ok(!JSON.stringify(view).includes("/x"));
});

test("searching the library finds notes by text, type name, tag and file name", () => {
  const groups = groupByVideo([note("/c/Guard.mp4", { title: "Entry", category: "detail" }), note("/c/Guard.mp4"), note("/c/Pass.mp4", { tags: ["elbow"] })]);
  const found = (text, filter = "") => viewLibrary(groups, { text, filter, openKey: null }, null, (id) => (id ? "Detail" : ""))
    .videos.map((video) => [video.name, video.count]);
  assert.deepEqual(found("detail"), [["Guard.mp4", 1]]);
  assert.deepEqual(found("guard"), [["Guard.mp4", 2]]);
  assert.deepEqual(found("", "tag:elbow"), [["Pass.mp4", 1]]);
  assert.deepEqual(found("nothing"), []);
});

test("a large library is cut short, and says so", () => {
  const many = Array.from({ length: SHOWN.notes + 5 }, () => note("/a/a.mp4", { title: "x" }));
  const view = (notes, text) => viewLibrary(groupByVideo(notes), { text, filter: "", openKey: null }, null, () => "");
  const found = view(many, "x");
  assert.deepEqual([found.videos[0].notes.length, found.videos[0].count, found.more], [SHOWN.notes, SHOWN.notes + 5, true]);
  assert.equal(view(many.slice(0, 3), "x").more, false);
  const second = Array.from({ length: SHOWN.notes }, () => note("/a/b.mp4", { title: "x" }));
  const both = view(many.slice(0, SHOWN.notes - 5).concat(second), "x");
  assert.equal(both.videos.reduce((sum, video) => sum + video.notes.length, 0), SHOWN.notes, "the limit is for all the videos together");
  const videos = view(Array.from({ length: SHOWN.videos + 1 }, (_, i) => note(`/a/${i}.mp4`)), "");
  assert.deepEqual([videos.videos.length, videos.more], [SHOWN.videos, true]);
});

test("a moved or renamed video is recognized by its size and duration", () => {
  const groups = groupByVideo([note("/old/Lesson.mp4")]);
  const facts = (extra) => ({ "/old/Lesson.mp4": Object.assign({ size: 5000, duration: 600 }, extra) });
  const at = (key, size, duration) => ({ key, size, duration });
  assert.equal(findMoved(groups, facts(), at("/new/Renamed.mp4", 5000, 600.1)).sure, true);
  assert.equal(findMoved(groups, facts(), at("/new/Lesson.mp4", 5001, 600)), null, "same name and another size is another video");
  assert.equal(findMoved(groups, facts(), at("/new/Lesson.mp4", 5000, 700)), null);
  assert.equal(findMoved(groups, facts(), at("/old/Lesson.mp4", 5000, 600)), null, "it is where it was");
  assert.equal(findMoved(groups, { "/old/Lesson.mp4": { duration: 600 } }, at("/new/Renamed.mp4", 5000, 600)), null, "one match alone is not enough");
  assert.equal(findMoved(groups, { "/old/Lesson.mp4": { size: 5000 } }, at("/new/Renamed.mp4", 5000, 600)), null);
  assert.equal(findMoved(groups, facts({ notAt: ["/new/Renamed.mp4"] }), at("/new/Renamed.mp4", 5000, 600)), null, "the user said no");
});

test("the name alone is only a question, and only when nothing else is known", () => {
  const old = note("/old/01.mp4");
  const current = { key: "/new/01.mp4", size: 5000, duration: 600 };
  assert.equal(findMoved(groupByVideo([old]), {}, current).sure, false);
  assert.equal(findMoved(groupByVideo([old]), {}, { key: "/new/02.mp4", size: 5000, duration: 600 }), null);
  assert.equal(findMoved(groupByVideo([old, note("/new/01.mp4")]), {}, current), null, "the open video already has its own notes");
  assert.equal(findMoved(groupByVideo([old]), { "/old/01.mp4": { duration: 90 } }, current), null, "what is known says no");
  const sure = note("/other/Real.mp4");
  const facts = { "/other/Real.mp4": { size: 5000, duration: 600 } };
  assert.equal(findMoved(groupByVideo([sure, old]), facts, current).group.key, "/other/Real.mp4", "a sure match goes first");
});
