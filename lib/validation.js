// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Checks everything that comes from outside: panel messages and stored data.
 * Pure functions, no IINA APIs.
 */
const { LIMITS, CATEGORIES, foldText } = require("./common.js");

const ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value) => typeof value === "string" && ID_PATTERN.test(value);

/** Replaces broken Unicode and drops control characters, except tabs and line breaks. */
function cleanText(value) {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\ufffe\uffff]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])/g, "\ufffd")
    .replace(/(^|[^\ud800-\udbff])[\udc00-\udfff]/g, "$1\ufffd")
    .trim();
}

/** "Sweep, #half guard, sweep" -> ["Sweep", "half guard"]. */
function splitTags(text) {
  const seen = new Set();
  return text.split(",")
    .map((tag) => cleanText(tag).replace(/^#+/, "").replace(/\s+/g, " ").trim())
    .filter((tag) => tag && !seen.has(foldText(tag)) && seen.add(foldText(tag)));
}

/** The tags of a saved note. Notes from before 0.4.0 have none. */
function storedTags(note) {
  return Array.isArray(note.tags) ? note.tags.filter((tag) => typeof tag === "string" && tag !== "") : [];
}

/**
 * Reads the editor fields from a panel message.
 * Returns { fields } or { error }. Text over the limit is refused, never cut.
 */
function readFields(payload) {
  if (!isObject(payload)) return { error: "unexpected" };
  const { title, description, category, tags } = payload;
  if ([title, description, tags].some((text) => typeof text !== "string")) return { error: "unexpected" };
  if (category !== "" && !CATEGORIES.includes(category)) return { error: "unexpected" };
  const fields = {
    title: cleanText(title).replace(/\s+/g, " "),
    description: cleanText(description),
    category,
    tags: splitTags(tags),
  };
  if (fields.tags.length > LIMITS.tags) return { error: "too-many-tags" };
  if (
    fields.title.length > LIMITS.title || fields.description.length > LIMITS.description ||
    fields.tags.some((tag) => tag.length > LIMITS.tag)
  ) {
    return { error: "too-long" };
  }
  return { fields };
}

/** What to look for in the library, or null. */
function readQuery(payload) {
  if (!isObject(payload)) return null;
  const { text, filter } = payload;
  if (typeof text !== "string" || text.length > LIMITS.search) return null;
  if (typeof filter !== "string" || !/^($|type:|tag:)/.test(filter)) return null;
  return { text, filter };
}

/** True for a note this version can show. Unknown categories are allowed on purpose. */
function isStoredNote(note) {
  return (
    isObject(note) &&
    isId(note.id) &&
    typeof note.mediaKey === "string" &&
    note.mediaKey.startsWith("/") &&
    Number.isFinite(note.timestampSeconds) &&
    note.timestampSeconds >= 0 &&
    ["title", "description", "category", "createdAt", "updatedAt"].every((key) => typeof note[key] === "string")
  );
}

module.exports = { isObject, isId, cleanText, splitTags, storedTags, readFields, readQuery, isStoredNote };
