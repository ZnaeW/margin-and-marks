"""Drives the real panel in WebKit and the real runtime in JavaScriptCore.

Run with: xvfb-run -a python3 tests/webkit/test_panel.py [folder for screenshots]
"""
import json
import pathlib
import sys
import unittest

from harness import App, Overlay, Panel

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = pathlib.Path(sys.argv.pop()) if len(sys.argv) > 1 and not sys.argv[-1].startswith("-") else None
VIDEO = "/Videos/BJJ/Half Guard - Volume 2.mp4"
SAMPLES = [
    (261, "Half guard entry", "", "technique"),
    (832.5, "Elbow position", "Keep the elbow inside the knee line before moving the hips.", "detail", "half guard"),
    (1155, "Recover the guard", "", "technique"),
    (1472.35, "Don’t lose the underhook", "Check it before starting the sweep. " * 9, "review", "half guard, sweeps"),
    (2463, "", "", ""),
]

TAGGED = [
    (10, "Entry", "", "technique", "half guard"),
    (20, "Técnica de codo", "Keep it in", "detail", "Half Guard, elbow"),
    (30, "Only a title", "", ""),
    (40, "", "", ""),
]


class PanelTest(unittest.TestCase):
    def setUp(self):
        self.app = App(ROOT)
        self.panels = []

    def tearDown(self):
        for panel in self.panels:
            panel.close()

    def start(self, notes=(), video=VIDEO, position=1472.35, **options):
        self.app.run(f"var p = app.openPlayer(); p.open({json.dumps(video)}, {{ position: {position}, duration: 3300 }});")
        panel = Panel(self.app, "p", **options)
        self.panels.append(panel)
        panel.load()
        for seconds, title, description, category, *tags in notes:
            self.app.run(f"p.position = {seconds}; p.press('Ctrl+n');")
            panel.settle(0.05)
            self.fill(panel, title, description, category, *tags)
            self.click(panel, "#editor [type=submit]")
        self.app.run(f"p.position = {position};")
        return panel

    def click(self, panel, selector):
        panel.eval(f"document.querySelector({json.dumps(selector)}).click()")
        panel.settle(0.08)

    def fill(self, panel, title="", description="", category="", tags=""):
        panel.eval(f"""(() => {{
          title.value = {json.dumps(title)};
          tags.value = {json.dumps(tags)};
          description.value = {json.dumps(description)};
          category.value = {json.dumps(category)};
          title.dispatchEvent(new Event("input", {{ bubbles: true }}));
        }})()""")
        panel.settle(0.05)

    def key(self, panel, key, target="document.activeElement", **modifiers):
        init = json.dumps({"key": key, "bubbles": True, "cancelable": True, **modifiers})
        return panel.eval(f"!{target}.dispatchEvent(new KeyboardEvent('keydown', {init}))")

    def shot(self, panel, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            panel.screenshot(SHOTS / f"{name}.png")

    def text(self, panel, selector):
        return panel.eval(f"document.querySelector({json.dumps(selector)}).textContent")

    def visible(self, panel, selector):
        return panel.eval(f"document.querySelector({json.dumps(selector)}).getClientRects().length > 0")

    def titles(self, panel):
        return panel.eval("[...document.querySelectorAll('.note .title')].map((n) => n.textContent)")

    # Security

    def test_only_its_own_files_are_loaded_and_nothing_can_leave(self):
        panel = self.start()
        names = sorted(uri.rsplit("/", 1)[1] for uri in panel.requests)
        self.assertEqual(names, ["common.js", "review.js", "sidebar.css", "sidebar.html", "sidebar.js", "strings.js"])
        self.assertTrue(all(uri.startswith("file://") for uri in panel.requests))
        panel.eval("""(() => {
          window.violations = [];
          document.addEventListener("securitypolicyviolation", (e) => violations.push(e.effectiveDirective));
          fetch("https://example.invalid/").catch(() => {});
          try { new WebSocket("wss://example.invalid/"); } catch (_) {}
          new Image().src = "https://example.invalid/a.png";
          navigator.sendBeacon && navigator.sendBeacon("https://example.invalid/", "x");
          const script = document.createElement("script");
          script.textContent = "window.inlineRan = true";
          document.head.append(script);
          const remote = document.createElement("script");
          remote.src = "https://example.invalid/a.js";
          document.head.append(remote);
          const frame = document.createElement("iframe");
          frame.src = "https://example.invalid/";
          document.body.append(frame);
        })()""")
        panel.settle(0.4)
        violations = set(panel.eval("violations"))
        self.assertLessEqual({"connect-src", "img-src", "script-src-elem", "frame-src"}, violations)
        self.assertIsNone(panel.eval("window.inlineRan"))
        self.assertIsNone(panel.eval("(() => { try { return eval('1') } catch (_) { return null } })()"))
        self.assertEqual([uri for uri in panel.requests if uri.startswith("http")], [])

    def test_hostile_text_is_only_text(self):
        hostile = "<img src=x onerror='window.hacked=1'>`${window.hacked=1}`\\ </li><script>window.hacked=1</script>"
        panel = self.start([(10, hostile, hostile, "")])
        self.assertEqual(self.titles(panel), [hostile])
        self.assertEqual(self.text(panel, ".note .description"), hostile)
        self.assertEqual(panel.eval("document.querySelectorAll('.note img, .note script').length"), 0)
        self.assertIsNone(panel.eval("window.hacked"))

    def test_dropped_files_and_links_cannot_replace_the_panel(self):
        panel = self.start()
        for kind in ("dragover", "drop"):
            self.assertFalse(panel.eval(
                f"document.body.dispatchEvent(new Event('{kind}', {{ bubbles: true, cancelable: true }}))"))

    # Main flow

    def test_marker_note_jump_edit_delete_undo(self):
        panel = self.start(position=261.9)
        self.click(panel, "#add-marker")
        self.assertEqual(self.titles(panel), ["Marker"])
        self.assertEqual(self.text(panel, ".note .time"), "04:21")
        self.app.run("p.position = 832.5")
        self.click(panel, "#add-note")
        self.assertTrue(self.app.get("p.paused"))
        self.assertEqual(panel.eval("document.activeElement.id"), "title")
        self.fill(panel, "Elbow", "Keep it in", "detail")
        self.assertTrue(self.key(panel, "Enter", metaKey=True))
        panel.settle()
        self.assertFalse(self.app.get("p.paused"))
        self.assertEqual(self.titles(panel), ["Marker", "Elbow"])
        self.assertEqual(self.text(panel, ".note.latest .category"), "Detail")
        self.click(panel, ".note:nth-child(1) .jump")
        self.assertEqual(self.app.get("p.seeks"), [261.9])
        self.click(panel, ".note:nth-child(1) .edit")
        self.fill(panel, "Entry")
        self.click(panel, "#editor [type=submit]")
        self.click(panel, ".note:nth-child(1) .delete")
        self.assertEqual(self.titles(panel), ["Elbow"])
        self.click(panel, "#undo")
        self.assertEqual(self.titles(panel), ["Entry", "Elbow"])

    def test_typing_is_not_disturbed_by_updates(self):
        panel = self.start()
        self.click(panel, "#add-note")
        self.fill(panel, "Half wri")
        panel.eval("title.setSelectionRange(3, 3)")
        self.app.run("p.press('Ctrl+m'); p.focusWindow();")
        panel.settle()
        self.assertEqual(panel.eval("[title.value, title.selectionStart, document.activeElement.id]"), ["Half wri", 3, "title"])

    def test_escape_asks_before_discarding_text(self):
        panel = self.start()
        self.click(panel, "#add-note")
        self.fill(panel, "Something")
        self.key(panel, "Escape")
        self.assertTrue(self.visible(panel, "#discard-buttons"))
        self.shot(panel, "discard")
        self.click(panel, "#keep")
        self.assertEqual(panel.eval("title.value"), "Something")
        self.key(panel, "Escape")
        self.click(panel, "#discard")
        self.assertFalse(self.visible(panel, "#editor"))
        self.assertEqual(self.titles(panel), [])
        self.assertFalse(self.app.get("p.paused"))
        self.click(panel, "#add-note")
        self.key(panel, "Escape")
        panel.settle()
        self.assertFalse(self.visible(panel, "#editor"), "nothing written, nothing to ask")

    def test_confirmations_leave_but_undo_stays(self):
        panel = self.start()
        self.click(panel, "#add-marker")
        self.assertTrue(self.visible(panel, "#notice"))
        panel.settle(4.3)
        self.assertFalse(self.visible(panel, "#notice"))
        self.click(panel, ".note .delete")
        panel.settle(4.3)
        self.assertTrue(self.visible(panel, "#undo"))

    def test_reopened_app_shows_the_notes(self):
        self.start(SAMPLES)
        self.app.run("p.closeWindow(); app.quit();")
        panel = self.start()
        self.assertEqual(len(self.titles(panel)), 5)

    def test_changing_video_with_a_note_open(self):
        panel = self.start()
        self.click(panel, "#add-note")
        self.fill(panel, "Underhook")
        self.app.run("p.open('/Videos/Other.mp4', { paused: true })")
        panel.settle()
        self.assertIn("Half Guard - Volume 2.mp4", self.text(panel, "#editor-elsewhere"))
        self.shot(panel, "video-changed")
        self.click(panel, "#editor [type=submit]")
        self.assertEqual(self.titles(panel), [])
        self.app.run(f"p.open({json.dumps(VIDEO)})")
        panel.settle()
        self.assertEqual(self.titles(panel), ["Underhook"])

    def test_copy_notes(self):
        panel = self.start([(10, "A `quoted` title", "first\nsecond", "detail"), (20, "", "", "")])
        self.click(panel, "#copy")
        self.assertEqual(panel.clipboard(),
                         "# Half Guard - Volume 2.mp4\n\n- **00:10** A `quoted` title (Detail)  \n  first  \n  second\n- **00:20** Marker\n")
        self.assertEqual(self.text(panel, "#copy"), "Copied")
        self.assertEqual(panel.eval("document.activeElement.id"), "copy")
        self.assertEqual(panel.eval("document.querySelectorAll('.copy-source').length"), 0)
        panel.settle(2.2)
        self.assertEqual(self.text(panel, "#copy"), "Copy notes")
        self.click(panel, ".note .delete")
        self.click(panel, ".note .delete")
        self.assertFalse(self.visible(panel, "#copy"))

    # Finding and reviewing

    def search(self, panel, text=None, choice=None):
        if text is not None:
            panel.eval(f"(() => {{ search.value = {json.dumps(text)}; search.dispatchEvent(new Event('input', {{ bubbles: true }})); }})()")
        if choice is not None:
            panel.eval(f"(() => {{ filter.value = {json.dumps(choice)}; filter.dispatchEvent(new Event('change', {{ bubbles: true }})); }})()")
        panel.settle(0.25)

    def test_search_and_filter(self):
        panel = self.start(TAGGED)
        self.assertEqual(self.text(panel, "#count"), "4 notes")
        self.search(panel, "TECNICA codo")
        self.assertEqual(self.titles(panel), ["Técnica de codo"])
        self.assertEqual(self.text(panel, "#count"), "1 of 4 notes")
        self.assertEqual(panel.eval("document.querySelectorAll('.mark.aside').length"), 3)
        self.shot(panel, "search")
        self.search(panel, "nothing like this")
        self.assertEqual(self.text(panel, "#count"), "No notes match.")
        self.assertFalse(self.visible(panel, "#copy"))
        self.key(panel, "Escape", target="search")
        panel.settle()
        self.assertEqual(len(self.titles(panel)), 4)
        self.assertEqual(panel.eval("[...filter.options].map((o) => o.textContent)"),
                         ["All", "Detail", "Technique", "#half guard", "#elbow"])
        self.search(panel, choice="tag:half guard")
        self.assertEqual(self.titles(panel), ["Entry", "Técnica de codo"])
        self.click(panel, "#copy")
        self.assertEqual(panel.clipboard(), "# Half Guard - Volume 2.mp4\n\n- **00:10** Entry (Technique) #half-guard\n"
                         "- **00:20** Técnica de codo (Detail) #half-guard #elbow  \n  Keep it in\n")
        self.click(panel, "#add-marker")
        self.assertEqual(len(self.titles(panel)), 5, "a new note is never hidden by the search")
        self.assertEqual(panel.eval("filter.value"), "")

    def test_tags_are_suggested(self):
        panel = self.start(TAGGED)
        self.click(panel, "#add-note")
        chips = "[...document.querySelectorAll('#tag-suggestions button')].map((b) => b.textContent)"
        self.assertEqual(panel.eval(chips), ["half guard", "elbow"])
        self.fill(panel, "New", tags="guillotine, HALF")
        panel.eval("tags.dispatchEvent(new Event('input', { bubbles: true }))")
        self.assertEqual(panel.eval(chips), ["half guard"])
        self.shot(panel, "tags")
        self.click(panel, "#tag-suggestions button")
        self.assertEqual(panel.eval("[tags.value, document.activeElement.id]"), ["guillotine, half guard, ", "tags"])
        self.assertTrue(self.key(panel, "Enter", metaKey=True))
        panel.settle()
        self.assertEqual(self.text(panel, ".note.latest .tags"), "#guillotine#half guard")

    def test_all_the_videos(self):
        other = "/Videos/BJJ/Guard Passing.mp4"
        self.start([(30, "Knee cut", "Keep the elbow close", "technique", "passing")], video=other)
        self.app.run("p.closeWindow(); app.quit();")
        panel = self.start(TAGGED)
        self.click(panel, "#view-library")
        self.assertEqual(self.text(panel, "#count"), "2 videos")
        self.assertEqual(panel.eval("[...document.querySelectorAll('.video-name')].map((n) => n.textContent)"),
                         ["Half Guard - Volume 2.mp4", "Guard Passing.mp4"])
        self.assertIn("open now", self.text(panel, ".video-detail"))
        self.click(panel, ".video:nth-child(2) .toggle")
        self.assertEqual(panel.eval("[...document.querySelectorAll('#library .title')].map((n) => n.textContent)"), ["Knee cut"])
        self.assertTrue(self.visible(panel, ".video:nth-child(2) .bring"))
        self.shot(panel, "library")
        self.search(panel, "elbow")
        self.assertEqual(self.text(panel, "#count"), "2 notes found")
        self.shot(panel, "library-search")
        self.click(panel, ".video:nth-child(2) .jump")
        self.assertIn("Open Guard Passing.mp4, in BJJ", self.text(panel, "#notice-text"))
        panel.settle(4.3)
        self.assertTrue(self.visible(panel, "#notice"), "it stays until the video is opened")
        self.app.run(f"p.open({json.dumps(other)})")
        panel.settle()
        self.assertEqual(self.app.get("p.seeks.slice(-1)"), [30])
        self.assertFalse(self.visible(panel, "#notice"))
        self.click(panel, "#view-video")
        self.assertEqual(panel.eval("[...document.querySelectorAll('#notes .title')].map((n) => n.textContent)"), ["Knee cut"])

    def test_notes_of_a_moved_video(self):
        self.app.run(f"var p = app.openPlayer(); p.open({json.dumps(VIDEO)}, {{ size: 5000 }}); p.press('Ctrl+m'); p.closeWindow(); app.quit();")
        self.app.run("var p = app.openPlayer(); p.open('/Volumes/Study/Volume 2.mp4', { size: 5000 });")
        panel = Panel(self.app, "p")
        self.panels.append(panel)
        panel.load()
        self.assertIn("saved for this same file as Half Guard - Volume 2.mp4, in BJJ", self.text(panel, "#moved-text"))
        self.shot(panel, "moved")
        self.click(panel, "#bring")
        self.assertEqual(self.titles(panel), ["Marker"])
        self.assertFalse(self.visible(panel, "#moved"))
        self.click(panel, "#undo")
        self.assertEqual(self.titles(panel), [])
        self.click(panel, "#decline")
        self.assertFalse(self.visible(panel, "#moved"))

    def test_review(self):
        panel = self.start(TAGGED)
        self.click(panel, "#start-review")
        self.assertFalse(self.visible(panel, "#list-area"))
        self.assertEqual(self.text(panel, "#review-left"), "3 left", "a marker has nothing to ask")
        self.assertFalse(self.visible(panel, "#review-text"))
        self.assertEqual(panel.eval("document.activeElement.id"), "review-show")
        self.shot(panel, "review-question")
        first = self.text(panel, "#review-title")
        self.click(panel, "#review-show")
        self.assertTrue(self.visible(panel, "#review-text"))
        self.assertEqual(panel.eval("document.activeElement.id"), "review-got")
        self.shot(panel, "review-answer")
        self.click(panel, "#review-watch")
        self.assertEqual(self.app.get("p.seeks.length"), 1)
        self.click(panel, "#review-again")
        self.assertEqual(self.text(panel, "#review-left"), "3 left")
        seen = []
        for _ in range(3):
            seen.append(self.text(panel, "#review-title"))
            self.click(panel, "#review-show")
            self.click(panel, "#review-got")
        self.assertEqual(sorted(seen), ["Entry", "Only a title", "Técnica de codo"])
        self.assertEqual(seen[-1], first, "it comes back at the end")
        self.assertEqual(self.text(panel, "#review-summary"), "You reviewed 3 notes. 1 needed another try.")
        self.click(panel, "#review-close")
        self.assertEqual(len(self.titles(panel)), 4)
        self.search(panel, choice="tag:elbow")
        self.click(panel, "#start-review")
        self.assertEqual(self.text(panel, "#review-left"), "1 left", "only what is in view")
        self.key(panel, "Escape")
        panel.settle()
        self.assertTrue(self.visible(panel, "#list-area"))

    # Marks

    def test_timeline_in_the_panel(self):
        panel = self.start(SAMPLES, position=100)
        self.app.run("p.emit('mpv.playback-restart')")
        panel.settle()
        lefts = panel.eval("[...document.querySelectorAll('.mark')].map((m) => parseFloat(m.style.left))")
        self.assertEqual([round(x, 1) for x in lefts], [round(s[0] / 33, 1) for s in SAMPLES])
        self.assertEqual(panel.eval("document.querySelectorAll('.current').length"), 0)
        click = """(() => { const box = document.querySelectorAll('.mark')[%d].getBoundingClientRect();
          timeline.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + box.width / 2 + %d })); })()"""
        panel.eval(click % (2, 6))
        self.app.run("p.emit('mpv.playback-restart')")
        panel.settle()
        self.assertEqual(self.app.get("p.seeks"), [1155])
        self.assertEqual(panel.eval("document.querySelector('.note.current .title').textContent"), "Recover the guard")
        self.assertEqual(panel.eval("document.querySelectorAll('.mark.current').length"), 1)
        self.shot(panel, "timeline")
        panel.eval(click % (2, 70))
        panel.settle()
        self.assertEqual(self.app.get("p.seeks.length"), 1, "a click away from the marks does nothing")

    def test_previous_next_and_marking_earlier(self):
        panel = self.start()
        self.assertFalse(self.visible(panel, "#steps"), "nothing to move through yet")
        self.app.run("p.position = 100")
        self.click(panel, "#add-marker")
        self.assertEqual(panel.eval("[earlier.value, earlier.selectedOptions[0].text]"), ["0", "when I press"])
        panel.eval("(() => { earlier.value = '5'; earlier.dispatchEvent(new Event('change', { bubbles: true })); })()")
        panel.settle()
        self.assertEqual(panel.eval("earlier.value"), "5")
        self.app.run("p.position = 200")
        self.click(panel, "#add-marker")
        self.app.run("p.position = 0")
        self.click(panel, "#go-next")
        self.click(panel, "#go-next")
        self.click(panel, "#go-previous")
        self.assertEqual(self.app.get("p.seeks"), [100, 195, 100])

    def test_marks_and_text_over_the_video(self):
        for dark in (False, True):
            self.app = App(ROOT)
            panel = self.start(SAMPLES, position=100, height=400)
            self.app.run("app.advance(50)")
            overlay = Overlay(self.app, "p", width=960, height=540, dark=dark)
            self.panels.append(overlay)
            overlay.load()
            self.app.run("p.emit('iina.plugin-overlay-loaded'); p.emit('mpv.playback-restart')")
            overlay.settle()
            self.assertEqual(sorted(uri.rsplit("/", 1)[1] for uri in overlay.requests),
                             ["common.js", "overlay.css", "overlay.html", "overlay.js"])
            self.assertEqual(overlay.eval("document.querySelectorAll('.mark').length"), 5)
            self.assertFalse(self.visible(overlay, "#note"))
            self.app.run("p.position = 1473; p.emit('mpv.playback-restart')")
            overlay.settle()
            self.assertTrue(self.visible(overlay, "#note"))
            self.assertIn("underhook", self.text(overlay, "#title"))
            self.assertEqual(overlay.eval("document.querySelectorAll('.mark.current').length"), 1)
            self.assertEqual(overlay.eval("[...document.querySelectorAll('body *')].filter((n) => n.getClientRects().length && (n.getBoundingClientRect().right > innerWidth || n.getBoundingClientRect().bottom > innerHeight)).length"), 0)
            self.shot(overlay, f"video-{'dark' if dark else 'bright'}")
            self.app.run("p.position = 1480; p.emit('mpv.playback-restart')")
            overlay.settle()
            self.assertFalse(self.visible(overlay, "#note"), "it leaves by itself")
            self.app.run("p.position = 2464; p.emit('mpv.playback-restart')")
            overlay.settle()
            self.assertFalse(self.visible(overlay, "#note"), "a marker has no text to show")
            self.assertEqual(overlay.eval("document.querySelectorAll('.mark.current').length"), 1)

    def test_hostile_text_over_the_video(self):
        hostile = "<img src=x onerror='window.hacked=1'>`${window.hacked=1}`"
        self.start([(10, hostile, hostile, "")], position=11)
        self.app.run("app.advance(50)")
        overlay = Overlay(self.app, "p", width=640, height=360)
        self.panels.append(overlay)
        overlay.load()
        self.app.run("p.emit('iina.plugin-overlay-loaded')")
        overlay.settle()
        self.assertEqual(self.text(overlay, "#title"), hostile)
        self.assertEqual(overlay.eval("document.images.length"), 0)
        self.assertIsNone(overlay.eval("window.hacked"))

    # Keyboard

    def test_arrows_and_focus(self):
        panel = self.start(SAMPLES)
        panel.eval("document.querySelector('.note .jump').focus()")
        self.key(panel, "ArrowDown")
        self.key(panel, "ArrowDown")
        self.assertIn("Recover", panel.eval("document.activeElement.getAttribute('aria-label')"))
        panel.eval("document.activeElement.closest('.note').querySelector('.delete').focus()")
        panel.eval("document.activeElement.click()")
        panel.settle()
        self.assertIn("underhook", panel.eval("document.activeElement.getAttribute('aria-label')"))

    def test_space_plays_and_pauses_unless_a_control_has_the_keyboard(self):
        panel = self.start()
        self.assertTrue(self.key(panel, " ", target="document.body"))
        panel.settle()
        self.assertTrue(self.app.get("p.paused"))
        self.click(panel, "#add-note")
        self.assertFalse(self.key(panel, " ", target="title"))

    def test_every_control_has_a_name(self):
        panel = self.start(SAMPLES)
        self.click(panel, "#add-note")
        self.assertEqual(panel.eval("""[...document.querySelectorAll('button, input, select, textarea')]
          .filter((n) => n.getClientRects().length)
          .filter((n) => !(n.getAttribute('aria-label') || n.textContent.trim() || (n.labels && n.labels.length)))
          .map((n) => n.id)"""), [])

    # States and layout

    def test_states_explain_themselves(self):
        self.app.run("var p = app.openPlayer(); p.open('https://example.test/live')")
        panel = Panel(self.app, "p", height=220)
        self.panels.append(panel)
        panel.load()
        self.assertIn("not with streams", self.text(panel, "#reason"))
        self.assertTrue(panel.eval("document.getElementById('add-marker').disabled"))
        self.assertFalse(self.visible(panel, "#list-area"))
        self.shot(panel, "stream")

    def test_damaged_notes_can_be_restored(self):
        panel = self.start(SAMPLES)
        self.app.run("p.closeWindow(); app.disk.preferences = 'garbage'; app.quit();")
        panel = self.start()
        self.assertIn("there is a safety copy", self.text(panel, "#problem-text"))
        self.assertEqual(self.text(panel, "#restore"), "Restore 5 notes from the safety copy")
        self.shot(panel, "restore")
        self.click(panel, "#restore")
        self.assertEqual(len(self.titles(panel)), 5)

    def test_nothing_is_cut_off_at_any_width(self):
        for width in (300, 360, 500):
            for dark in (False, True):
                with self.subTest(width=width, dark=dark):
                    self.app = App(ROOT)
                    panel = self.start(SAMPLES, width=width, height=700, dark=dark)
                    self.assertEqual(panel.eval("matchMedia('(prefers-color-scheme: dark)').matches"), dark)
                    overflow = """[...document.querySelectorAll('body *')].filter((n) => n.getClientRects().length &&
                      n.getBoundingClientRect().right > innerWidth + 0.5).map((n) => n.id || n.className)"""
                    self.assertEqual(panel.eval(overflow), [])
                    self.assertTrue(self.visible(panel, ".note:nth-child(4) .more"))
                    theme = "dark" if dark else "light"
                    self.shot(panel, f"list-{width}-{theme}")
                    self.click(panel, "#view-library")
                    self.click(panel, ".video .toggle")
                    panel.eval("options.open = true")
                    self.assertEqual(panel.eval(overflow), [])
                    self.click(panel, "#start-review")
                    self.click(panel, "#review-show")
                    self.assertEqual(panel.eval(overflow), [])
                    self.click(panel, "#review-end")
                    self.click(panel, "#view-video")
                    panel.eval("options.open = false")
                    self.click(panel, "#add-note")
                    self.fill(panel, "Don’t lose the underhook", "Check it before starting the sweep.", "review", "half guard, sweeps")
                    self.assertEqual(panel.eval(overflow), [])
                    self.shot(panel, f"editor-{width}-{theme}")
                    panel.close()
                    self.panels.clear()

    def test_text_contrast(self):
        script = """(() => {
          const parse = (value) => {
            const n = value.match(/[\\d.]+/g).map(Number);
            return n.length === 3 ? [...n, 1] : n;
          };
          const over = (top, under) => under.map((c, i) => top[i] * top[3] + c * (1 - top[3]));
          const light = (rgb) => rgb.map((c) => c / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
          const base = matchMedia('(prefers-color-scheme: dark)').matches ? [44, 44, 46] : [236, 236, 236];
          return [...document.querySelectorAll('body *')].filter((n) => n.getClientRects().length && !n.disabled &&
            [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())).map((n) => {
              let back = base;
              const chain = [];
              for (let p = n; p instanceof Element; p = p.parentElement) chain.unshift(p);
              chain.forEach((p) => { back = over(parse(getComputedStyle(p).backgroundColor), back); });
              const style = getComputedStyle(n);
              const colour = parse(style.color);
              const front = over([colour[0], colour[1], colour[2], colour[3] * Number(style.opacity)], back);
              const [a, b] = [light(front), light(back)].sort((x, y) => y - x);
              return [n.id || n.className || n.tagName, Math.round((a + 0.05) / (b + 0.05) * 100) / 100];
            }).filter(([, ratio]) => ratio < 4.5);
        })()"""
        for dark in (False, True):
            self.app = App(ROOT)
            panel = self.start(SAMPLES, height=900, dark=dark)
            self.click(panel, ".note:nth-child(5) .delete")
            self.click(panel, "#add-note")
            with self.subTest(dark=dark):
                self.assertEqual(panel.eval(script), [])
                self.click(panel, "#cancel")
                panel.eval("options.open = true")
                self.click(panel, "#view-library")
                self.click(panel, ".video .toggle")
                self.assertEqual(panel.eval(script), [])
                self.click(panel, "#start-review")
                self.click(panel, "#review-show")
                self.assertEqual(panel.eval(script), [])

    def test_thousands_of_notes_stay_quick(self):
        panel = self.start()
        self.app.run("""
          var note = (i, key) => ({ id: "n" + i, mediaKey: key, timestampSeconds: i, title: "Note " + i, description: "x".repeat(200),
            category: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
          app.memory.library = JSON.stringify({ schemaVersion: 1, revision: 1, notes: Array.from({ length: 5000 },
            (_, i) => note(i, i < 500 ? %s : "/Videos/" + (i %% 40) + ".mp4")) });
        """ % json.dumps(VIDEO))
        took = self.app.get("(() => { const t = Date.now(); p.press('Ctrl+m'); return Date.now() - t; })()")
        panel.settle()
        self.assertEqual(len(self.titles(panel)), 501)
        print(f"\n  marker with 5,000 stored notes: {took} ms")
        self.assertLess(took, 500)


if __name__ == "__main__":
    unittest.main(verbosity=1)
