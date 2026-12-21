"""Inline src/engine.js and src/land.json into src/page.html -> index.html (a single self-contained page)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / "src"
page = (src / "page.html").read_text()
page = page.replace("/*ENGINE*/", (src / "engine.js").read_text()).replace("__LAND__", (src / "land.json").read_text()).replace("__MARKETS__", (src / "markets.json").read_text())
(root / "index.html").write_text(page)
print("wrote", root / "index.html", len(page), "bytes")

# Globe visualization: src/globe.html + land outlines + packed cities -> globe/index.html
globe = (src / "globe.html").read_text().replace("__LAND__", (src / "land.json").read_text()).replace("__CITIES__", (src / "cities.b64").read_text().strip())
(root / "globe").mkdir(exist_ok=True)
(root / "globe" / "index.html").write_text(globe)
print("wrote", root / "globe" / "index.html", len(globe), "bytes")

# Port and canal slot market: ports/page.html + ports/engine.js -> ports/index.html
ports = root / "ports"
(ports / "index.html").write_text((ports / "page.html").read_text().replace("/*ENGINE*/", (ports / "engine.js").read_text()))
print("wrote", ports / "index.html")
