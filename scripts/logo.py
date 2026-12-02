# Builds the Effectified logo from Inter Display Bold (public/fonts): the wordmark, kerned by HarfBuzz, with square
# i-dots; and the mark, two brackets around a square, drawn in the wordmark's units. Writes the path data the site
# renders inline (src/data/logo.json), the files people download (public/mark.svg, public/logo.svg,
# public/favicon.svg), and white masters for images made from HTML (brand/logo/, which brand/og.html uses).
#
#   uv run --with fonttools --with brotli --with uharfbuzz python scripts/logo.py

import io
import json
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONT = ROOT / "public/fonts/InterDisplay-Bold.woff2"
WORD = "Effectified"

# Font units (2048 to the em). The i's stem and its dot are 336 wide; the cap height is 1490.
CAP = 1490
DOT = 336
TRACKING = -46
# The mark: brackets as tall as a capital, their stroke three quarters of the stem, around a square of one and a half
# dots, the arms short enough that the brackets read as brackets and not as a frame.
STROKE, ARM, SQUARE, GAP = 252, 240, 504, 190
MARK_WIDTH = 2 * (STROKE + GAP) + SQUARE
# Space between the mark and the wordmark in the lockup, and the logo's vertical extent (top of the dots to the
# bottom of the round letters).
SPACE = 420
TOP, BOTTOM = -1510, 30


def main() -> None:
    font = TTFont(FONT)
    font.flavor = None
    ttf = io.BytesIO()
    font.save(ttf)
    body, dots, width = wordmark(font, ttf.getvalue())
    mark = mark_paths()
    logo = {
        "wordmark": {"width": width, "top": TOP, "height": BOTTOM - TOP, "dot": DOT, "body": body, "dots": dots},
        "mark": {"width": MARK_WIDTH, "height": CAP, **mark},
        "space": SPACE,
    }
    (ROOT / "src/data/logo.json").write_text(json.dumps(logo, indent="\t") + "\n")
    write_files(logo)
    print("wrote src/data/logo.json, public/{mark,logo,favicon}.svg, brand/logo/{lockup,wordmark}.svg")


def wordmark(font: TTFont, ttf: bytes) -> tuple[str, list[str], int]:
    """The wordmark's letters as one path, its two square i-dots as their own paths, and its advance width."""
    shaper = hb.Font(hb.Face(hb.Blob(ttf)))
    buffer = hb.Buffer()
    buffer.add_str(WORD)
    buffer.guess_segment_properties()
    hb.shape(shaper, buffer, {"liga": False, "kern": True})
    glyphs = font.getGlyphSet()
    order = font.getGlyphOrder()
    pen = SVGPathPen(glyphs, ntos=lambda n: str(round(n)))
    dots: list[str] = []
    x = 0
    for info, position in zip(buffer.glyph_infos, buffer.glyph_positions):
        letter = WORD[info.cluster]
        moved = TransformPen(pen, (1, 0, 0, -1, x + position.x_offset, 0))
        for contour in contours(glyphs[order[info.codepoint]]):
            bounds = BoundsPen(glyphs)
            contour.replay(bounds)
            left, bottom, right, top = bounds.bounds
            # Inter's round i-dot becomes a square as wide as the stem, on the same centre.
            if letter == "i" and bottom > CAP * 0.75:
                cx, cy, half = x + (left + right) / 2, (bottom + top) / 2, DOT / 2
                dots.append(f"M{round(cx - half)} {round(-cy - half)}h{DOT}v{DOT}h-{DOT}Z")
                continue
            contour.replay(moved)
        x += position.x_advance + TRACKING
    return pen.getCommands(), dots, x - TRACKING


def contours(glyph) -> list[RecordingPen]:
    """A glyph's outline, one recording per contour."""
    recording = RecordingPen()
    glyph.draw(recording)
    result, current = [], RecordingPen()
    for operator, operands in recording.value:
        current.value.append((operator, operands))
        if operator in ("closePath", "endPath"):
            result.append(current)
            current = RecordingPen()
    return result


def mark_paths() -> dict[str, str]:
    """The mark's left bracket, right bracket and square, in a box MARK_WIDTH by CAP with its origin at the top left."""

    def bracket(outer: int, inward: int) -> str:
        inner, tip = outer + inward * STROKE, outer + inward * (STROKE + ARM)
        return f"M{outer} 0H{tip}V{STROKE}H{inner}V{CAP - STROKE}H{tip}V{CAP}H{outer}Z"

    left = STROKE + GAP
    top = (CAP - SQUARE) // 2
    return {
        "left": bracket(0, 1),
        "right": bracket(MARK_WIDTH, -1),
        "square": f"M{left} {top}h{SQUARE}v{SQUARE}h-{SQUARE}Z",
    }


def write_files(logo: dict) -> None:
    mark, word = logo["mark"], logo["wordmark"]
    shapes = f'<path d="{mark["left"]}"/><path d="{mark["right"]}"/><path d="{mark["square"]}"/>'
    (ROOT / "public/mark.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {MARK_WIDTH} {CAP}" fill="currentColor" role="img" '
        f'aria-label="Effectified">{shapes}</svg>\n'
    )
    # The favicon: the mark in white on a zinc tile, inset a sixth of the tile.
    tile = round(CAP * 1.5)
    inset_x, inset_y = (tile - MARK_WIDTH) / 2, (tile - CAP) / 2
    (ROOT / "public/favicon.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {tile} {tile}"><rect width="{tile}" height="{tile}" '
        f'rx="{round(tile * 0.22)}" fill="#18181a"/><g fill="#fff" transform="translate({inset_x:g} {inset_y:g})">'
        f"{shapes}</g></svg>\n"
    )
    total = MARK_WIDTH + SPACE + word["width"]
    letters = "".join(f'<path d="{d}"/>' for d in [word["body"], *word["dots"]])
    lockup = (
        f'viewBox="0 {TOP} {total} {BOTTOM - TOP}" role="img" aria-label="Effectified">'
        f'<g transform="translate(0 {-CAP})">{shapes}</g><g transform="translate({MARK_WIDTH + SPACE} 0)">{letters}</g></svg>\n'
    )
    (ROOT / "public/logo.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" {lockup}')
    brand = ROOT / "brand/logo"
    brand.mkdir(exist_ok=True)
    (brand / "lockup.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" fill="#ffffff" {lockup}')
    # The headline wordmark: the letters and a square full stop, a dot's width after the last letter.
    stop = f'<path d="M{word["width"] + DOT // 2} {-DOT}h{DOT}v{DOT}h-{DOT}Z"/>'
    (brand / "wordmark.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" fill="#ffffff" viewBox="0 {TOP} {word["width"] + DOT * 1.5:g} '
        f'{BOTTOM - TOP}" role="img" aria-label="Effectified.">{letters}{stop}</svg>\n'
    )


if __name__ == "__main__":
    main()
