"""Runs the plugin in the engines IINA uses, with a simulated player around it.

The plugin's runtime runs in JavaScriptCore and its panel in a WebKit web view,
through WebKitGTK. Only the player itself (tests/support/fake-iina.js) is fake.

Needs Linux with: python3-gi gir1.2-webkit2-4.1 xvfb
"""
import json
import pathlib
import time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
gi.require_version("JavaScriptCore", "4.1")
from gi.repository import Gdk, GLib, Gtk, JavaScriptCore, WebKit2  # noqa: E402

# WebKit has to start before the first bare JavaScriptCore context, or web views never load.
_WARM_UP = WebKit2.WebView()

# Same contract as the object IINA injects in every plugin web view.
BRIDGE = """
window.iina = {
  _handlers: {},
  onMessage(name, handler) { this._handlers[name] = handler; },
  postMessage(name, data) { webkit.messageHandlers.iina.postMessage([name, JSON.stringify(data)]); },
  _emit(name, data) {
    const handler = this._handlers[name];
    if (typeof handler === "function") handler(data ? JSON.parse(data) : undefined);
  },
};
"""


class App:
    """The runtime side: a JavaScriptCore context holding the fake IINA."""

    def __init__(self, root, entry="main.js"):
        self.root = pathlib.Path(root)
        info = json.loads((self.root / "Info.json").read_text())
        sources = {
            str(p.relative_to(self.root)): p.read_text()
            for p in self.root.rglob("*")
            if p.suffix in (".js", ".html", ".css") and "tests" not in p.parts and "node_modules" not in p.parts
        }
        self.js = JavaScriptCore.Context()
        self.run((pathlib.Path(__file__).parent.parent / "support" / "fake-iina.js").read_text())
        options = {"entry": entry, "preferenceDefaults": info.get("preferenceDefaults", {}),
                   "permissions": info.get("permissions", [])}
        self.run(f"var app = createFakeApp({json.dumps(sources)}, {json.dumps(options)});")

    def run(self, code):
        value = self.js.evaluate(code, -1)
        error = self.js.get_exception()
        if error:
            self.js.clear_exception()
            raise RuntimeError(f"{error.get_message()} (line {error.get_line_number()})\n{error.get_backtrace_string()}")
        return value

    def get(self, expression):
        text = self.run(f"JSON.stringify({expression})")
        return None if text.is_undefined() else json.loads(text.to_string())


class Panel:
    """One page of the plugin: a WebKit web view connected to one player."""

    file, outbox = "sidebarFile", "outbox"

    def __init__(self, app, player, width=360, height=640, dark=False):
        self.app, self.player, self.requests = app, player, []
        Gtk.Settings.get_default().set_property("gtk-application-prefer-dark-theme", dark)
        manager = WebKit2.UserContentManager()
        manager.add_script(WebKit2.UserScript.new(
            BRIDGE, WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserScriptInjectionTime.START, None, None))
        manager.connect("script-message-received::iina", self._from_panel)
        manager.register_script_message_handler("iina")
        self.view = WebKit2.WebView.new_with_user_content_manager(manager)
        self.view.connect("resource-load-started", lambda _v, _r, request: self.requests.append(request.get_uri()))
        # IINA's panels are transparent, so stand in for the sidebar behind them.
        colour = Gdk.RGBA()
        colour.parse(self.background(dark))
        self.view.set_background_color(colour)
        self.window = Gtk.Window()
        self.window.set_default_size(width, height)
        self.window.add(self.view)
        self.window.show_all()
        self.window.present()
        self.view.grab_focus()

    @staticmethod
    def background(dark):
        return "#2c2c2e" if dark else "#ececec"

    def load(self):
        file = self.app.get(f"{self.player}.{self.file}")
        self.view.load_uri((self.app.root / file).resolve().as_uri())
        self.wait(lambda: not self.view.is_loading() and self.eval("document.readyState") == "complete")
        self.settle()

    def _from_panel(self, _manager, result):
        name, body = json.loads(result.get_js_value().to_json(0))
        self.app.run(f"{self.player}.fromPanel({json.dumps(name)}, {json.dumps(body)})")

    @staticmethod
    def spin(milliseconds=5):
        GLib.timeout_add(milliseconds, Gtk.main_quit)
        Gtk.main()

    def pump(self):
        self.spin()
        for script in self.app.get(f"{self.player}.{self.outbox}.splice(0)"):
            self.view.evaluate_javascript(script, -1, None, None, None, None)

    def settle(self, seconds=0.15):
        """Lets both sides exchange messages, moving the simulated clock along."""
        end = time.time() + seconds
        while time.time() < end:
            self.pump()
            self.app.run("app.advance(10)")

    def wait(self, condition, timeout=8):
        end = time.time() + timeout
        while time.time() < end:
            self.pump()
            if condition():
                return
        raise TimeoutError("condition not met")

    def eval(self, expression):
        box = {}

        def done(view, result):
            try:
                value = view.evaluate_javascript_finish(result)
                box["value"] = None if value.is_undefined() else json.loads(value.to_json(0) or "null")
            except GLib.Error as error:
                box["error"] = error.message

        self.view.evaluate_javascript(expression, -1, None, None, None, done)
        end = time.time() + 8
        while not box and time.time() < end:
            self.spin(1)
        if "error" in box:
            raise RuntimeError(box["error"])
        return box.get("value")

    def screenshot(self, path):
        box = {}

        def done(view, result):
            box["surface"] = view.get_snapshot_finish(result)

        self.view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)
        self.wait(lambda: box)
        box["surface"].write_to_png(str(path))

    @staticmethod
    def clipboard():
        return Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text()

    def close(self):
        self.window.destroy()
        self.spin()


class Overlay(Panel):
    """The page over the video. `dark` picks a dark or a bright picture behind it."""

    file, outbox = "overlayFile", "overlayOutbox"

    @staticmethod
    def background(dark):
        return "#16202c" if dark else "#e9e4d8"
