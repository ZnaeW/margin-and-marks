const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ROOT, INFO, PACKAGED, read } = require("./support/helpers.js");

const CODE = PACKAGED.filter((file) => /\.(js|html|css)$/.test(file));

test("the plugin only asks for permissions to draw, and for no domains", () => {
  assert.deepEqual(INFO.permissions, ["show-osd", "video-overlay"]);
  assert.equal(INFO.allowedDomains, undefined);
});

test("nothing in the package can reach the network, run programs or build code from text", () => {
  const forbidden = [
    /https?:\/\//i, /\bfetch\b/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\biina\.(http|ws)\b/,
    /\b(http|ws|global|standaloneWindow|playlist|subtitle)\b\s*[,}].*=\s*iina\b/, /\.exec\(/, /\bexec\s*\(/,
    /\beval\s*\(/, /new Function/, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, /\bimport\s*\(/,
    /utils\.(open|ask|prompt|chooseFile|keychain)/, /mpv\.(set|command)\b/, /setClickable/,
    /clipboardData|navigator\.clipboard|["']paste["']/, /core\.open\b/, /core\.(getHistory|getRecentDocuments)/,
  ];
  CODE.forEach((file) => forbidden.forEach((pattern) =>
    assert.doesNotMatch(read(file), pattern, `${file} matches ${pattern}`)));
});

test("the only file the plugin touches is its own safety copy", () => {
  const paths = CODE.flatMap((file) => read(file).match(/@(data|tmp|video|audio|sub|current)\/[^"'`]*/g) || []);
  assert.deepEqual(paths, ["@data/notes-safety-copy.json"]);
});

test("the security policy of each page blocks everything but local scripts and styles", () => {
  ["sidebar.html", "overlay.html"].forEach((page) => {
    assert.match(read(page),
      /content="default-src 'none'; script-src file:; style-src file:; base-uri 'none'; form-action 'none'"/);
    assert.doesNotMatch(read(page), /\son\w+=|style="|<a\s|<iframe/i);
  });
});

test("the page over the video can't send anything back", () => {
  assert.doesNotMatch(read("overlay.js"), /postMessage/);
});

test("every source file says who wrote it and under which license", () => {
  CODE.forEach((file) => {
    assert.match(read(file), /SPDX-License-Identifier: MIT/, file);
    assert.match(read(file), /Copyright \(c\) 2026 ZnaeW/, file);
  });
  assert.equal(INFO.author.name, "ZnaeW");
  assert.match(read("LICENSE"), /MIT License[\s\S]*Copyright \(c\) 2026 ZnaeW/);
});

test("the changelog covers the current version", () => {
  assert.ok(read("CHANGELOG.md").includes(`## [${INFO.version}]`));
});

test("no file in the repository contains a home folder path or an email address", () => {
  const skip = new Set([".git", "dist", "node_modules", "__pycache__"]);
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (skip.has(entry.name)) return [];
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
  walk(ROOT).filter((file) => !/\.png$/.test(file) && file !== __filename).forEach((file) => {
    const text = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(text, /\/(Users|home)\/[a-z]/, file);
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.(com|net|org|cl|io)\b/, file);
  });
});

test("the package holds exactly the reviewed files, with Info.json at its root", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "margin-and-marks-"));
  try {
    const build = () => {
      execFileSync("sh", [path.join(ROOT, "scripts", "package.sh"), out]);
      return fs.readFileSync(path.join(out, `margin-and-marks-${INFO.version}.iinaplgz`));
    };
    const first = build();
    assert.ok(first.equals(build()), "building twice gives the same file");
    const listed = execFileSync("unzip", ["-Z1", path.join(out, `margin-and-marks-${INFO.version}.iinaplgz`)], { encoding: "utf8" });
    assert.deepEqual(listed.trim().split("\n").sort(), PACKAGED.slice().sort());
  } finally {
    fs.rmSync(out, { recursive: true });
  }
});
