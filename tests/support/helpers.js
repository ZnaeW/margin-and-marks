const fs = require("node:fs");
const path = require("node:path");
const { createFakeApp } = require("./fake-iina.js");
const { encodeMessage, decodeMessage } = require("../../lib/common.js");

const ROOT = path.join(__dirname, "..", "..");
const INFO = JSON.parse(fs.readFileSync(path.join(ROOT, "Info.json"), "utf8"));
/** Exactly the files that go into the installable package. */
const PACKAGED = [
  "Info.json", "main.js", "sidebar.html", "sidebar.css", "sidebar.js", "review.js",
  "overlay.html", "overlay.css", "overlay.js",
  "lib/common.js", "lib/library.js", "lib/media.js", "lib/storage.js", "lib/strings.js", "lib/validation.js",
  "LICENSE",
];
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

function launchApp() {
  const sources = {};
  PACKAGED.filter((file) => file !== "LICENSE").forEach((file) => { sources[file] = read(file); });
  return createFakeApp(sources, {
    entry: INFO.entry,
    preferenceDefaults: INFO.preferenceDefaults,
    permissions: INFO.permissions,
  });
}

/** Plays the part of the panel: runs what IINA would inject and answers like the page does. */
function connectPanel(player) {
  const panel = {
    state: null,
    position: null,
    receive() {
      player.outbox.splice(0).forEach((script) => {
        const window = { iina: { _emit: (name, data) => {
          panel[name] = decodeMessage(data ? JSON.parse(data) : undefined);
        } } };
        new Function("window", script)(window);
      });
      return panel.state;
    },
    send(name, value) {
      player.fromPanel(name, JSON.stringify(encodeMessage(value)));
      return panel.receive();
    },
    save(fields, extra) {
      const { token, values } = panel.receive().editor;
      return panel.send("save", Object.assign({ token, resume: true }, values, fields, extra));
    },
    type(fields) {
      const { token, values } = panel.receive().editor;
      return panel.send("typing", Object.assign({ token, typed: true }, values, fields));
    },
  };
  panel.send("ready");
  panel.send("visible", true);
  return panel;
}

/** What the page over the video was last told. */
function readOverlay(app, player) {
  app.advance(30);
  const seen = { visible: player.overlayVisible };
  player.overlayOutbox.splice(0).forEach((script) => {
    const window = { iina: { _emit: (name, data) => { seen[name] = decodeMessage(JSON.parse(data)); } } };
    new Function("window", script)(window);
  });
  return seen;
}

const HALF_GUARD = "/Videos/Volume 1/Half Guard.mp4";

/** An app with one window playing a video and its panel connected. */
function start(options) {
  const app = launchApp();
  const player = app.openPlayer();
  player.open(HALF_GUARD, Object.assign({ position: 261.9, duration: 3300 }, options));
  return { app, player, panel: connectPanel(player) };
}

module.exports = { ROOT, INFO, PACKAGED, HALF_GUARD, read, launchApp, connectPanel, readOverlay, start };
