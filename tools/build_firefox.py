"""Build the Firefox version of the extension from the Chrome source in this repo (-> firefox/).

Usage:  python3 tools/build_firefox.py
Your add-on ID is kept: edit it once in firefox/manifest.json and rebuilds will preserve it.

Differences handled here, so the Chrome source stays untouched:
  * Firefox has no background service worker: it runs an event page, and the safest form is ONE
    classic script. So palette.js + background.js are merged (module syntax removed).
  * Firefox's promise-based API is `browser`; every script that uses `chrome.*` gets it passed in.
  * Canvas fallback for the palette (document canvas) in case OffscreenCanvas is missing.
  * Synthetic mouse events must not break if `view: window` is rejected across the content-script boundary.
  * Manifest: gecko id, data_collection_permissions, no minimum_chrome_version.
"""
import json, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, DST = ROOT, os.path.join(ROOT, "firefox")
API = "(globalThis.browser || globalThis.chrome)"

def read(p): return open(os.path.join(SRC, p), encoding="utf8").read()
def write(p, s):
    full = os.path.join(DST, p); os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w", encoding="utf8").write(s)
def sub(s, old, new, count=1):
    assert s.count(old) == count, f"expected {count} x {old!r}, found {s.count(old)}"
    return s.replace(old, new)

existing_id = None
try:
    existing_id = json.load(open(os.path.join(DST, "manifest.json")))["browser_specific_settings"]["gecko"]["id"]
except Exception:
    pass
if os.path.exists(DST): shutil.rmtree(DST)
for item in ("icons", "LICENSE"):
    s = os.path.join(SRC, item)
    if os.path.isdir(s): shutil.copytree(s, os.path.join(DST, item))
    elif os.path.exists(s): shutil.copy(s, DST)

# -- platforms: copied, with one robustness fix in base.js
for f in ("base", "youtube", "youtubemusic", "spotify", "soundcloud"):
    s = read(f"src/platforms/{f}.js")
    if f == "base":
        s = sub(s, "        el.dispatchEvent(new Ctor(type, init));",
"""        let ev;
        try {
          ev = new Ctor(type, init);
        } catch (_) {
          // Some browsers reject a `view` from another scope; it isn't needed for dispatch.
          const { view, ...rest } = init;
          ev = new Ctor(type, rest);
        }
        el.dispatchEvent(ev);""")
    write(f"src/platforms/{f}.js", s)

# -- content script: receive the promise-based API as a parameter
c = read("src/content/content.js")
assert c.count("(() => {") >= 1 and c.rstrip().endswith("})();")
c = c.replace("(() => {", "((chrome) => {", 1)
c = c.rstrip()[: -len("})();")] + f"}})({API});\n"
write("src/content/content.js", c)

# -- popup: wrap in a function that receives the API
p = read("src/popup/popup.js")
write("src/popup/popup.js", f"(function (chrome) {{\n{p}\n}})({API});\n")
write("src/popup/popup.html", read("src/popup/popup.html"))
write("src/popup/popup.css", read("src/popup/popup.css"))

# -- background: merge palette.js + background.js into one classic script
pal = read("src/background/palette.js")
pal = pal.replace("export const ", "const ").replace("export async function ", "async function ").replace("export function ", "function ")
assert "export " not in re.sub(r"/\*.*?\*/|//[^\n]*", "", pal, flags=re.S), "leftover export in palette"
pal = sub(pal, "  const canvas = new OffscreenCanvas(SIZE, SIZE);",
"""  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(SIZE, SIZE);
  } else {
    canvas = document.createElement('canvas'); // event pages are real documents
    canvas.width = canvas.height = SIZE;
  }""")
bg = read("src/background/background.js")
bg = sub(bg, "import { extractPalette, NEUTRAL } from './palette.js';\n", "")
write("src/background/background.js",
      f"(function (chrome) {{\n'use strict';\n// ---- palette.js (merged for Firefox) ----\n{pal}\n// ---- background.js ----\n{bg}\n}})({API});\n")

# -- manifest
m = json.loads(read("manifest.json"))
m.pop("minimum_chrome_version", None)
m["background"] = {"scripts": ["src/background/background.js"]}
m["browser_specific_settings"] = {"gecko": {
    "id": existing_id or "ump-mini-player@ump.local",
    "strict_min_version": "140.0",
    "data_collection_permissions": {"required": ["none"]},
}}
write("manifest.json", json.dumps(m, indent=2) + "\n")
print("built", DST, "| add-on id:", m["browser_specific_settings"]["gecko"]["id"])
