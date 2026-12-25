const test = require("node:test");
const assert = require("node:assert/strict");
const { LIMITS, CATEGORIES, encodeMessage, decodeMessage, formatTime, noteAt, percentOf, notesToMarkdown } = require("../lib/common.js");
const { cleanText, readFields, isStoredNote, isId } = require("../lib/validation.js");
const { describeMedia } = require("../lib/media.js");
const { STRINGS, createTranslator } = require("../lib/strings.js");

const fields = (extra) => Object.assign({ title: "", description: "", category: "", tags: "" }, extra);

test("text keeps meaning and loses what could damage storage", () => {
  assert.equal(cleanText("  a\r\nb\u0000\u0007\tc  "), "a\nb\tc");
  assert.equal(cleanText("x\ud83dy"), "x\ufffdy");
  assert.equal(cleanText("\udd4bx"), "\ufffdx");
  assert.equal(cleanText("🥋 ñ 日本"), "🥋 ñ 日本");
  assert.equal(readFields(fields({ title: "two\nlines" })).fields.title, "two lines");
});

test("text over the limit is refused, not cut", () => {
  assert.equal(readFields(fields({ title: "a".repeat(LIMITS.title) })).error, undefined);
  assert.equal(readFields(fields({ title: "a".repeat(LIMITS.title + 1) })).error, "too-long");
  assert.equal(readFields(fields({ description: "a".repeat(LIMITS.description + 1) })).error, "too-long");
});

test("malformed fields are refused", () => {
  [undefined, null, 1, "x", [], {}, fields({ title: 1 }), fields({ description: null }), fields({ category: "nope" }),
    fields({ category: ["detail"] })].forEach((value) => assert.ok(readFields(value).error, JSON.stringify(value)));
});

test("ids and stored notes are checked", () => {
  assert.ok(isId("nabc-1"));
  ["", "../x", "A", "a".repeat(41), 5, null, "<b>"].forEach((id) => assert.ok(!isId(id)));
  const note = { id: "n1", mediaKey: "/a", timestampSeconds: 0, title: "", description: "", category: "", createdAt: "", updatedAt: "" };
  assert.ok(isStoredNote(note));
  for (const bad of [{ timestampSeconds: -1 }, { timestampSeconds: null }, { timestampSeconds: NaN }, { mediaKey: "a.mp4" }, { title: null }]) {
    assert.ok(!isStoredNote(Object.assign({}, note, bad)), JSON.stringify(bad));
  }
});

test("messages survive any text and never carry template literal syntax", () => {
  const text = "`${alert(1)}` \\ \" ' </script> \u2028 🥋 \ud83d";
  const message = encodeMessage({ text });
  assert.match(message, /^[A-Za-z0-9\-_.!~*'()%]+$/);
  assert.equal(decodeMessage(message).text, text);
  [undefined, 5, {}, "%", "not json"].forEach((bad) => assert.equal(decodeMessage(bad), undefined));
});

test("times read like a player clock", () => {
  assert.deepEqual([0, 59.99, 261.9, 3600, 3861, NaN, -5].map(formatTime),
    ["00:00", "00:59", "04:21", "1:00:00", "1:04:21", "00:00", "00:00"]);
});

test("the note being passed is the last one reached a moment ago", () => {
  const notes = [10, 12, 60].map((seconds) => ({ seconds }));
  const at = (seconds) => { const note = noteAt(notes, seconds); return note && note.seconds; };
  assert.deepEqual([0, 9.6, 9.8, 11, 12, 17.9, 18.1, 60, 59, NaN, null].map(at),
    [null, null, 10, 10, 12, 12, null, 60, null, null, null]);
});

test("positions on the timeline stay inside it", () => {
  assert.deepEqual([[0, 100], [25, 100], [500, 100], [-5, 100]].map(([a, b]) => percentOf(a, b)), [0, 25, 100, 0]);
  [[1, 0], [1, null], [null, 10], [NaN, 10], [1, Infinity]].forEach(([a, b]) => assert.equal(percentOf(a, b), null));
});

test("notes can be taken elsewhere as Markdown", () => {
  const labels = { marker: "Marker", category: (id) => id.toUpperCase() };
  assert.equal(notesToMarkdown("Half Guard.mp4", [
    { seconds: 261.9, title: "Entry", description: "", category: "detail", tags: ["arm drag", "ñ"] },
    { seconds: 832, title: "Elbow 🥋", description: "Keep it in\nthen move", category: "", tags: [] },
    { seconds: 3861, title: "", description: "", category: "", tags: [] },
  ], labels), [
    "# Half Guard.mp4",
    "",
    "- **04:21** Entry (DETAIL) #arm-drag #ñ",
    "- **13:52** Elbow 🥋  ",
    "  Keep it in  ",
    "  then move",
    "- **1:04:21** Marker",
    "",
  ].join("\n"));
});

test("a video is identified by its whole path", () => {
  assert.deepEqual(describeMedia("/a/clip.mp4"), { key: "/a/clip.mp4", name: "clip.mp4" });
  assert.notEqual(describeMedia("/a/clip.mp4").key, describeMedia("/b/clip.mp4").key);
  assert.equal(describeMedia("/a//./x/../clip.mp4").key, "/a/clip.mp4");
  assert.equal(describeMedia("/a/cami\u0301n.mp4").key, describeMedia("/a/cam\u00edn.mp4").key);
  assert.equal(describeMedia("file:///a/100%25%20real.mp4").key, "/a/100% real.mp4");
  assert.equal(describeMedia("/a/100%20real.mp4").key, "/a/100%20real.mp4");
});

test("anything that is not a local file is refused with a reason", () => {
  [undefined, null, "", 5].forEach((path) => assert.equal(describeMedia(path).reason, "no-media"));
  ["https://x.test/a.mp4", "rtsp://x", "bd://1", "-", "a.mp4", "file:///%", "/"].forEach((path) =>
    assert.equal(describeMedia(path).reason, "not-local", path));
});

test("translations fall back to English", () => {
  assert.equal(createTranslator(["es-CL", "fr"])("editor.save"), "Save");
  assert.equal(createTranslator(undefined)("osd.marker", { time: "04:21" }), "Marker saved at 04:21");
  assert.equal(createTranslator(["en"])("missing.key"), "missing.key");
  CATEGORIES.forEach((id) => assert.ok(STRINGS.en[`category.${id}`]));
});
