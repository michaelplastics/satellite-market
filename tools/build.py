"""Inline src/engine.js and src/land.json into src/page.html -> index.html (a single self-contained page)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / "src"
page = (src / "page.html").read_text()
page = page.replace("/*ENGINE*/", (src / "engine.js").read_text()).replace("__LAND__", (src / "land.json").read_text()).replace("__MARKETS__", (src / "markets.json").read_text())
(root / "index.html").write_text(page)
print("wrote", root / "index.html", len(page), "bytes")
