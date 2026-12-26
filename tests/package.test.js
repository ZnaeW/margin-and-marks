const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFakeApp } = require("./support/fake-iina.js");
const { ROOT, INFO, PACKAGED, HALF_GUARD, read, connectPanel } = require("./support/helpers.js");

const CODE = PACKAGED.filter((file) => /\.(js|html|css)$/.test(file));

test("the plugin only asks for permissions to draw, and for no domains", () => {
  assert.deepEqual(INFO.permissions, ["show-osd", "video-overlay"]);
  assert.equal(INFO.allowedDomains, undefined);
});

test("nothing in the package can reach the network, run programs or build code from text", () => {
  const forbidden = [
    /https?:\/\//i, /\bfetch\b/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\biina\.(http|ws)\b/,
    /\bplaylist\.(?!list\(|play\()/, /\b(http|ws|global|standaloneWindow|subtitle)\b\s*[,}].*=\s*iina\b/, /\.exec\(/, /\bexec\s*\(/,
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
    const sum = createHash("sha256").update(first).digest("hex");
    assert.equal(fs.readFileSync(path.join(out, "SHA256SUMS.txt"), "utf8"), `${sum}  margin-and-marks-${INFO.version}.iinaplgz\n`);
  } finally {
    fs.rmSync(out, { recursive: true });
  }
});

test("the package works after IINA unpacks it", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "margin-and-marks-"));
  try {
    execFileSync("sh", [path.join(ROOT, "scripts", "package.sh"), out]);
    // The same commands as JavascriptPlugin.create(fromPackageURL:) in IINA 1.5.2.
    execFileSync("sh", ["-c", [
      `cp 'margin-and-marks-${INFO.version}.iinaplgz' 'temp.zip'`,
      "mkdir 'plugin' 'unpacked'",
      "unzip -q 'temp.zip' -d 'unpacked'",
      "mv 'unpacked'/* 'plugin'/",
    ].join(" && ")], { cwd: out });
    const installed = (file) => fs.readFileSync(path.join(out, "plugin", file), "utf8");
    const info = JSON.parse(installed("Info.json"));
    const sources = Object.fromEntries(PACKAGED.map((file) => [file, installed(file)]));
    const player = createFakeApp(sources, info).openPlayer();
    player.open(HALF_GUARD, { position: 5 });
    const panel = connectPanel(player);
    assert.ok(player.press("Ctrl+m"));
    assert.equal(panel.receive().notes[0].seconds, 5);
    // Everything the pages load has to be inside too.
    ["sidebar.html", "overlay.html"].forEach((page) => {
      const wanted = [...installed(page).matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
      assert.ok(wanted.length > 0);
      wanted.forEach((file) => assert.ok(sources[file], `${page} needs ${file}`));
    });
  } finally {
    fs.rmSync(out, { recursive: true });
  }
});

test("the manifest has what IINA requires to load a plugin", () => {
  ["name", "identifier", "version", "entry"].forEach((key) => assert.equal(typeof INFO[key], "string", key));
  assert.match(INFO.version, /^\d+\.\d+\.\d+$/);
  // IINA stores the notes under this identifier. Changing it would leave everyone's notes behind.
  assert.equal(INFO.identifier, "io.github.znaew.video-notes");
});

test("links between files in the documentation lead somewhere", () => {
  const documents = ["README.md", "CONTRIBUTING.md", "SECURITY.md", "CHANGELOG.md"]
    .concat(fs.readdirSync(path.join(ROOT, "docs"), { recursive: true }).filter((file) => file.endsWith(".md")).map((file) => path.join("docs", file)));
  const slug = (heading) => heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/ /g, "-");
  documents.forEach((document) => {
    const targets = [...read(document).matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)].map((match) => match[1] || match[2]);
    targets.filter((target) => !/^[a-z]+:/i.test(target)).forEach((target) => {
      const [file, anchor] = target.split("#");
      const full = file ? path.join(path.dirname(document), file) : document;
      assert.ok(fs.existsSync(path.join(ROOT, full)), `${document} links to ${target}`);
      if (!anchor) return;
      const headings = [...read(full).matchAll(/^#+ (.+)$/gm)].map((match) => slug(match[1]));
      assert.ok(headings.includes(anchor), `${document} links to ${target}`);
    });
  });
});
