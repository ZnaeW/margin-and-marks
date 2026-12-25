// SPDX-License-Identifier: MIT
// Copyright (c) 2026 ZnaeW

/*
 * Every text the user sees. To add a language, copy the "en" block, translate
 * the values and keep the keys. Missing keys fall back to English.
 */
(function (scope) {
  const STRINGS = {
    en: {
      "menu.marker": "Add Marker",
      "menu.note": "Add Note and Pause",
      "menu.previous": "Previous Note",
      "menu.next": "Next Note",
      "menu.panel": "Show Notes Panel",
      "menu.unavailable": "{title} (open a local video first)",

      "osd.marker": "Marker saved at {time}",

      "osd.note": "{index} of {count}: {time} {title}",
      "osd.no-previous": "No earlier notes",
      "osd.no-next": "No later notes",

      "actions.marker": "Marker",
      "actions.note": "Note and pause",
      "actions.previous": "Previous",
      "actions.next": "Next",
      "actions.earlier": "Save the time",
      "earlier.0": "when I press",
      "earlier.some": "{seconds} seconds before",
      "actions.shortcut": "Shortcut: {keys}",
      "actions.position": "Current position",
      "shortcuts.taken": "{keys} is already used by your IINA key bindings, so it won’t work here. Use the Plugin menu or these buttons.",

      "reason.no-media": "Open a video to start taking notes.",
      "reason.not-local": "Notes work with files on this Mac, not with streams.",
      "reason.loading": "The video is still loading. Try again in a moment.",

      "editor.new": "New note",
      "editor.edit": "Edit note",
      "editor.at": "at {time}",
      "editor.elsewhere": "This note belongs to {name}.",
      "editor.title": "Title",
      "editor.description": "Note",
      "editor.category": "Type",
      "editor.resume": "Resume playback when I finish",
      "editor.focus": "Click a field to start typing.",
      "editor.save": "Save",
      "editor.cancel": "Cancel",
      "editor.discard-question": "Discard what you wrote?",
      "editor.discard": "Discard",
      "editor.keep": "Keep writing",

      "category.none": "None",
      "category.concept": "Concept",
      "category.detail": "Detail",
      "category.technique": "Technique",
      "category.question": "Question",
      "category.exercise": "Exercise",
      "category.review": "Review",

      "list.none": "No notes for this video yet.",
      "list.one": "1 note",
      "list.many": "{count} notes",
      "list.marker": "Marker",
      "list.show-on-video": "Show on video",
      "list.copy": "Copy notes",
      "list.copied": "Copied",
      "list.copy-failed": "Couldn’t copy",
      "list.jump": "Go to {time}, {title}",
      "list.edit": "Edit",
      "list.delete": "Delete",
      "list.more": "Show more",
      "list.less": "Show less",

      "notice.marker": "Marker saved at {time}.",
      "notice.saved": "Note saved.",
      "notice.deleted": "Note deleted.",
      "notice.restored": "Note restored.",
      "notice.undo": "Undo",
      "notice.dismiss": "Dismiss",
      "notice.finish-first": "Save or cancel the open note first.",

      "error.not-found": "That note no longer exists.",
      "error.other-video": "That note belongs to another video.",
      "error.library-full": "The notes library is full. Delete some notes to add new ones.",
      "error.too-long": "That text is too long to save.",
      "error.save-failed": "IINA did not keep the change. Your text is still here, so try again.",
      "error.locked": "Notes can’t be saved until the problem below is fixed.",
      "error.unexpected": "Something went wrong, and nothing was changed. Try again.",

      "problem.damaged": "Your saved notes can’t be read. They haven’t been changed or deleted.",
      "problem.missing": "Your notes are missing from IINA’s settings, but there is a safety copy.",
      "problem.newer": "These notes were saved by a newer version of Margin & Marks. Update the plugin to open them.",
      "problem.restore-one": "Restore 1 note from the safety copy",
      "problem.restore-many": "Restore {count} notes from the safety copy",
      "problem.fresh": "Start with no notes",
      "problem.fresh-detail": "The old data is kept, not deleted.",

      "warning.copy": "The safety copy couldn’t be written, so your latest changes may be gone after you quit IINA. Check that this Mac has free disk space, then save any note to try again.",
      "warning.aside-one": "1 saved note couldn’t be read. It was kept, but it isn’t shown.",
      "warning.aside-many": "{count} saved notes couldn’t be read. They were kept, but they aren’t shown.",
    },
  };

  /** Picks the first supported language and returns a lookup function for it. */
  function createTranslator(languages) {
    const wanted = (Array.isArray(languages) ? languages : []).map((code) => String(code).toLowerCase());
    const match = wanted
      .map((code) => (STRINGS[code] ? code : code.split(/[-_]/)[0]))
      .find((code) => STRINGS[code]);
    const table = STRINGS[match] || STRINGS.en;
    return function translate(key, values) {
      const text = table[key] || STRINGS.en[key] || key;
      return text.replace(/\{(\w+)\}/g, (whole, name) =>
        values && values[name] !== undefined ? String(values[name]) : whole
      );
    };
  }

  const strings = { STRINGS, createTranslator };
  if (typeof module !== "undefined") module.exports = strings;
  else scope.MarginAndMarksStrings = strings;
})(this);
