// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Checks everything that comes from outside: panel messages and stored data.
 * Pure functions, no IINA APIs.
 */
const { LIMITS, CATEGORIES } = require("./common.js");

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

/**
 * Reads the editor fields from a panel message.
 * Returns { fields } or { error }. Text over the limit is refused, never cut.
 */
function readFields(payload) {
  if (!isObject(payload)) return { error: "unexpected" };
  const { title, description, category } = payload;
  if (typeof title !== "string" || typeof description !== "string") return { error: "unexpected" };
  if (category !== "" && !CATEGORIES.includes(category)) return { error: "unexpected" };
  const fields = {
    title: cleanText(title).replace(/\s+/g, " "),
    description: cleanText(description),
    category,
  };
  if (fields.title.length > LIMITS.title || fields.description.length > LIMITS.description) {
    return { error: "too-long" };
  }
  return { fields };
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

module.exports = { isObject, isId, cleanText, readFields, isStoredNote };
