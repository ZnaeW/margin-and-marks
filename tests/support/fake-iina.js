/*
 * A small stand-in for the parts of IINA 1.5.2 that this plugin touches.
 *
 * It copies observable behaviour, including the awkward parts that shaped the
 * plugin's design, so that tests fail here before they fail in the app:
 *   - preferences.sync() reports nothing when the disk write fails;
 *   - unreadable preferences look exactly like a first launch;
 *   - messages to the panel are pasted into a template literal, unescaped;
 *   - text sent on its own by the panel arrives with its escapes still in it;
 *   - sidebar.loadFile() drops every message listener;
 *   - overlay calls are ignored, without an error, until its page has loaded;
 *   - "iina.plugin-overlay-loaded" is sent for panels too, not only for overlays;
 *   - require() only works while a file is being evaluated;
 *   - changing a menu item after the menu was rebuilt is a crash.
 *
 * It runs in Node (unit tests) and in JavaScriptCore (tests/webkit).
 */

function createFakeApp(sources, options) {
  const settings = Object.assign({ entry: "main.js", preferenceDefaults: {}, permissions: [] }, options);
  const app = {
    disk: { preferences: null, data: {}, trash: [] },
    memory: {},
    failPreferenceWrites: false,
    failDataWrites: false,
    keyBindings: {},
    log: [],
    players: [],
    clock: 0,
  };
  let timers = [];
  let nextId = 1;

  const denied = (permission) => {
    throw new Error(`To call this API, the plugin must declare permission "${permission}" in its Info.json.`);
  };
  const hasNull = (value) =>
    value === null || (typeof value === "object" && Object.values(value).some(hasNull));

  app.launch = () => {
    let stored = {};
    try {
      stored = app.disk.preferences === null ? {} : JSON.parse(app.disk.preferences);
    } catch (_) {
      stored = {};
    }
    app.memory = stored;
    app.players = [];
    timers = [];
  };
  app.quit = () => app.launch();
  app.pendingTimers = () => timers.length;

  app.advance = (ms) => {
    const end = app.clock + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      app.clock = Math.max(app.clock, due.at);
      if (due.every === null) timers = timers.filter((t) => t !== due);
      else due.at += Math.max(1, due.every);
      due.run();
    }
    app.clock = end;
  };

  app.openPlayer = (playerOptions) => {
    const player = {
      windowLoaded: false,
      sidebarVisible: false,
      sidebarFile: null,
      media: null,
      position: null,
      paused: true,
      outbox: [],
      overlayFile: null,
      overlayLoaded: false,
      overlayVisible: false,
      overlayOutbox: [],
      menu: [],
      seeks: [],
      osd: [],
      playlist: [],
    };
    const listeners = {};
    let panelListeners = {};
    let menuItems = [];
    let evaluating = [];

    player.emit = (name, ...args) => (listeners[name] || []).slice().forEach((fn) => fn(...args));

    player.setPaused = (value) => {
      if (player.paused === value) return;
      player.paused = value;
      player.emit("mpv.pause.changed", value);
    };

    player.open = (path, { duration = 3300, position = 0, paused = false, size = 0 } = {}) => {
      player.media = { path, duration, size };
      player.position = position;
      player.paused = paused;
      player.emit("iina.file-started");
      if (!player.windowLoaded) {
        player.windowLoaded = true;
        player.emit("iina.window-loaded");
      }
      player.emit("iina.file-loaded", `file://${path}`);
    };
    player.stop = () => {
      player.media = null;
      player.position = null;
      player.emit("mpv.end-file");
    };
    player.closeWindow = () => {
      player.emit("iina.window-will-close");
      player.stop();
    };
    player.focusWindow = () => player.emit("iina.window-main.changed", true);

    player.properties = {
      path: () => (player.media ? player.media.path : null),
      "time-pos": () => (player.media ? player.position : null),
      duration: () => (player.media ? player.media.duration : null),
      "file-size": () => (player.media && player.media.size ? player.media.size : null),
      pause: () => player.paused,
      filename: () => (player.media ? player.media.path.split("/").pop() : null),
    };
    const property = (name) => (player.properties[name] ? player.properties[name]() : null);

    const status = {
      get paused() { return player.paused; },
      get position() { return player.position; },
      get duration() { return player.media ? player.media.duration : null; },
      get isNetworkResource() { return Boolean(player.media && /^[a-z]+:\/\//.test(player.media.path)); },
      get url() {
        if (!player.media) return null;
        return /^[a-z]+:\/\//.test(player.media.path) ? player.media.path : `file://${player.media.path}`;
      },
    };

    const messageScript = (name, data) => {
      let argument;
      if (typeof data === "number" || typeof data === "boolean") argument = "`" + data + "`";
      else if (typeof data === "string") argument = '`"' + data + '"`';
      else if (data && typeof data === "object") argument = "String.raw`" + JSON.stringify(data) + "`";
      return `window.iina._emit(\`${name}\`${argument ? `, ${argument}` : ""})`;
    };

    const dataPath = (path) => {
      if (typeof path !== "string" || !/^@(data|tmp)\//.test(path) || path.includes("..")) denied("file-system");
      return path;
    };

    const menuItem = (title, action, itemOptions) => {
      const definition = Object.assign({ enabled: true, selected: false, keyBinding: null }, itemOptions);
      const item = { action, isSeparator: false, live: true };
      ["title", "enabled", "selected", "keyBinding"].forEach((key) => {
        let value = key === "title" ? title : definition[key];
        Object.defineProperty(item, key, {
          get: () => value,
          set: (next) => {
            if (item.shown) throw new Error("IINA would crash: this menu item may already be gone");
            value = next;
          },
        });
      });
      return item;
    };

    /** Presses a shortcut or clicks a menu entry, the way IINA's menu would. */
    player.press = (keyBinding) => {
      const item = menuItems.find((candidate) => candidate.keyBinding === keyBinding);
      if (!item || !item.enabled || app.keyBindings[keyBinding]) return false;
      item.action(item);
      return true;
    };
    player.menuTitles = () => menuItems.map((item) => (item.enabled ? item.title : `(${item.title})`));
    player.choose = (title) => {
      const item = menuItems.find((candidate) => candidate.title === title && candidate.enabled);
      if (!item) return false;
      item.action(item);
      return true;
    };

    /** Delivers what the panel sent: `body` is JSON text, as WebKit hands it over. */
    player.fromPanel = (name, body) => {
      const callback = panelListeners[name];
      if (!callback) return;
      if (body === undefined || body === null) return callback();
      if (body.startsWith('"') && body.endsWith('"')) return callback(body.slice(1, -1));
      if (/^[0-9]+(\.[0-9]+)?$/.test(body)) return callback(Number(body));
      try {
        callback(JSON.parse(body));
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        callback();
      }
    };

    const iina = {
      console: {
        log: (...parts) => app.log.push(parts.join(" ")),
        warn: (part) => app.log.push(String(part)),
        error: (part) => app.log.push(String(part)),
      },
      core: {
        status,
        window: { get loaded() { return player.windowLoaded; } },
        getVersion: () => ({ iina: "1.5.2", build: "184", mpv: "simulated" }),
        pause: () => player.setPaused(true),
        resume: () => player.setPaused(false),
        seekTo: (seconds) => {
          player.seeks.push(seconds);
          player.position = seconds;
        },
        osd: (text) => (settings.permissions.includes("show-osd") ? void player.osd.push(text) : denied("show-osd")),
      },
      mpv: {
        getFlag: (name) => property(name) === true,
        getNumber: (name) => Number(property(name) || 0),
        getString: (name) => { const v = property(name); return v === null ? undefined : String(v); },
        getNative: (name) => { const v = property(name); return v === null ? undefined : v; },
        command: () => {},
        set: () => denied("file-system"),
      },
      event: {
        on: (name, callback) => {
          if (!/^(mpv|iina)\.[^.]+(\.changed)?$/.test(name)) throw new Error(`Incorrect event name syntax: "${name}"`);
          (listeners[name] = listeners[name] || []).push(callback);
          return String(nextId++);
        },
        off: () => {},
      },
      preferences: {
        get: (key) => {
          if (Object.prototype.hasOwnProperty.call(app.memory, key)) return app.memory[key];
          if (Object.prototype.hasOwnProperty.call(settings.preferenceDefaults, key)) return settings.preferenceDefaults[key];
          app.log.push(`Trying to get preference value for undefined key ${key}`);
          return undefined;
        },
        set: (key, value) => { app.memory[key] = value; },
        sync: () => {
          if (app.failPreferenceWrites || hasNull(app.memory)) {
            app.log.push("Unable to write preferences file");
            return;
          }
          app.disk.preferences = JSON.stringify(app.memory);
        },
      },
      file: {
        exists: (path) => Object.prototype.hasOwnProperty.call(app.disk.data, dataPath(path)),
        read: (path) => {
          if (!Object.prototype.hasOwnProperty.call(app.disk.data, dataPath(path))) throw new Error("Cannot read file");
          return app.disk.data[path];
        },
        write: (path, content) => {
          dataPath(path);
          app.log.push(`file.write ${path}: ${content.length}`);
          if (app.failDataWrites) throw new Error("Cannot write file: no space left");
          app.disk.data[path] = content;
        },
        delete: (path) => { delete app.disk.data[dataPath(path)]; },
        trash: (path) => {
          app.disk.trash.push(app.disk.data[dataPath(path)]);
          delete app.disk.data[path];
        },
      },
      // Playing what is already in the playlist needs no permission. Adding files does.
      playlist: {
        list: () => player.playlist.map((filename) => ({ filename, title: null, isPlaying: false, isCurrent: false })),
        play: (index) => {
          player.emit("mpv.end-file");
          player.open(player.playlist[index]);
        },
        add: () => denied("file-system"),
      },
      http: { get: () => denied("network-request"), post: () => denied("network-request") },
      utils: { exec: () => undefined, preferredLocalizations: () => (playerOptions && playerOptions.languages) || ["en"] },
      input: {
        getAllKeyBindings: () => app.keyBindings,
        normalizeKeyCode: (code) => {
          const parts = code.split("+");
          let key = parts.pop();
          const order = ["Ctrl", "Alt", "Shift", "Meta"];
          let mods = order.filter((mod) => parts.some((part) => part.toLowerCase() === mod.toLowerCase()));
          if (mods.includes("Shift") && /^[a-z]$/i.test(key)) {
            key = key.toUpperCase();
            mods = mods.filter((mod) => mod !== "Shift");
          }
          return mods.concat(key).join("+");
        },
      },
      menu: {
        item: menuItem,
        separator: () => ({ isSeparator: true }),
        addItem: (item) => menuItems.push(item),
        items: () => menuItems,
        removeAllItems: () => { menuItems = []; },
        forceUpdate: () => menuItems.forEach((item) => { item.shown = true; }),
      },
      sidebar: {
        loadFile: (path) => {
          if (!player.windowLoaded) throw new Error("sidebar.loadFile called when window is not available.");
          if (!(path in sources)) throw new Error(`No such file: ${path}`);
          player.sidebarFile = path;
          panelListeners = {};
          startTimer(false)(() => player.emit("iina.plugin-overlay-loaded"), 0);
        },
        show: () => {
          if (!player.windowLoaded) throw new Error("sidebar.show called when window is not available.");
          player.sidebarVisible = true;
        },
        hide: () => { player.sidebarVisible = false; },
        onMessage: (name, callback) => { panelListeners[name] = callback; },
        postMessage: (name, data) => player.outbox.push(messageScript(name, data)),
      },
      overlay: {
        loadFile: (path) => {
          if (!settings.permissions.includes("video-overlay")) throw new Error("overlay API called without permission.");
          if (!player.windowLoaded) throw new Error("overlay.loadFile called when window is not available.");
          if (!(path in sources)) throw new Error(`No such file: ${path}`);
          player.overlayFile = path;
          startTimer(false)(() => {
            player.overlayLoaded = true;
            player.emit("iina.plugin-overlay-loaded");
          }, 20);
        },
        show: () => { if (player.overlayLoaded) player.overlayVisible = true; },
        hide: () => { if (player.overlayLoaded) player.overlayVisible = false; },
        setClickable: () => { throw new Error("The overlay must not take clicks away from IINA"); },
        postMessage: (name, data) => { if (player.overlayLoaded) player.overlayOutbox.push(messageScript(name, data)); },
      },
    };

    const folder = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");
    const cache = {};
    const evaluate = (path, asModule) => {
      if (!(path in sources)) throw new Error(`Cannot read script ${path}`);
      evaluating.push(path);
      try {
        const body = asModule ? `const module = {};\n${sources[path]}\nreturn module.exports;` : sources[path];
        return new Function("iina", "require", "setTimeout", "setInterval", "clearTimeout", "clearInterval", body)(
          iina, requireFile, startTimer(false), startTimer(true), stopTimer, stopTimer
        );
      } finally {
        evaluating.pop();
      }
    };
    const requireFile = (path) => {
      if (cache[path]) return cache[path];
      if (!evaluating.length) throw new Error("IINA would crash: require() called outside file evaluation");
      const parts = [];
      (folder(evaluating[evaluating.length - 1]) + path).split("/").forEach((part) => {
        if (part === "..") parts.pop();
        else if (part !== "." && part !== "") parts.push(part);
      });
      return (cache[path] = evaluate(parts.join("/"), true));
    };
    const startTimer = (repeats) => (run, ms) => {
      const id = String(nextId++);
      timers.push({ id, run, at: app.clock + (ms || 0), every: repeats ? ms || 1 : null });
      return id;
    };
    const stopTimer = (id) => { timers = timers.filter((timer) => timer.id !== id); };

    if (playerOptions && playerOptions.windowLoaded) player.windowLoaded = true;
    if (playerOptions && playerOptions.media) {
      player.media = { path: playerOptions.media, duration: 3300 };
      player.position = playerOptions.position || 0;
      player.paused = playerOptions.paused !== false;
    }
    player.iina = iina;
    evaluate(settings.entry, false);
    app.players.push(player);
    return player;
  };

  app.launch();
  return app;
}

if (typeof module !== "undefined") module.exports = { createFakeApp };
