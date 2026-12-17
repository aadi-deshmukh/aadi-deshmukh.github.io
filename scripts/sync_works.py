#!/usr/bin/env python3
"""
sync_works.py — Zero-friction PDF-to-Editorial-JSON extraction pipeline for works/<slug>/.

Usage:
  python3 scripts/sync_works.py

Workflow:
  1. Scans works/<slug>/ for *.pdf (and optional meta.json overrides) without mutating works/.
  2. Uses macOS native PDFKit + AppKit (via Swift) to extract layout-aware text lines,
     PDF annotations (respecting Square redactions and FreeText overlays), and high-DPI
     page renders for figures.
  3. Parses front matter (title, authors, venue, supervisors, date, abstract), multi-column
     reading order, sections/subsections, inline & display math, high-res cropped figures
     (saved to assets/works/<slug>/fig-*.png), references, acknowledgements, and appendices.
  4. Writes structured article JSON to data/works/<slug>.json and syncs metadata into
     content.json as the single source of truth (never exposing PDF URLs or download links).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops

REPO_ROOT = Path(__file__).resolve().parent.parent
WORKS_DIR = REPO_ROOT / "works"
FUN_WORKS_DIR = REPO_ROOT / "fun_works"
HONOURS_DIR = REPO_ROOT / "honours"
DATA_WORKS_DIR = REPO_ROOT / "data" / "works"
ASSETS_WORKS_DIR = REPO_ROOT / "assets" / "works"
CONTENT_JSON_PATH = REPO_ROOT / "content.json"

SWIFT_EXTRACTOR = r"""
import Foundation
import PDFKit
import AppKit

struct LineItem: Codable {
    let text: String
    let x: Double
    let yTop: Double
    let w: Double
    let h: Double
}

struct AnnotItem: Codable {
    let type: String
    let x: Double
    let yTop: Double
    let w: Double
    let h: Double
    let contents: String
}

struct PageItem: Codable {
    let pageNumber: Int
    let width: Double
    let height: Double
    let lines: [LineItem]
    let annotations: [AnnotItem]
    let renderedImagePath: String?
}

struct DocOutput: Codable {
    let title: String
    let author: String
    let creationYear: String
    let pageCount: Int
    let pages: [PageItem]
}

let args = CommandLine.arguments
guard args.count >= 3 else {
    fputs("Usage: swift_extract <pdf_path> <render_dir> [figures|slides]\n", stderr)
    exit(1)
}

let pdfPath = args[1]
let renderDir = args[2]
let renderMode = args.count >= 4 ? args[3] : "figures"
let url = URL(fileURLWithPath: pdfPath)
guard let doc = PDFDocument(url: url) else {
    fputs("Failed to open PDF: \(pdfPath)\n", stderr)
    exit(1)
}

let attrs = doc.documentAttributes ?? [:]
let metaTitle = (attrs[PDFDocumentAttribute.titleAttribute] as? String) ?? ""
let metaAuthor = (attrs[PDFDocumentAttribute.authorAttribute] as? String) ?? ""
var creationYear = ""
if let cDate = attrs[PDFDocumentAttribute.creationDateAttribute] as? Date {
    let df = DateFormatter()
    df.dateFormat = "yyyy"
    creationYear = df.string(from: cDate)
}

var pagesOut: [PageItem] = []
let figRegex = try! NSRegularExpression(pattern: "^(?:\\((?:TOP|BOTTOM)\\)\\s*)?Figure\\s+(?:[0-9]+(?:\\.[0-9]+)?[A-Z]?|[A-Z](?:\\.[0-9]+)?)\\s*:", options: [.caseInsensitive])

for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    let box = page.bounds(for: .mediaBox)
    let pageW = Double(box.width)
    let pageH = Double(box.height)

    var annots: [AnnotItem] = []
    for a in page.annotations {
        let ab = a.bounds
        let yTop = pageH - Double(ab.origin.y + ab.size.height)
        annots.append(AnnotItem(
            type: a.type ?? "",
            x: Double(ab.origin.x),
            yTop: yTop,
            w: Double(ab.size.width),
            h: Double(ab.size.height),
            contents: a.contents ?? ""
        ))
    }

    var lines: [LineItem] = []
    var hasFigureCaption = false
    if let sel = page.selection(for: box) {
        for l in sel.selectionsByLine() {
            let b = l.bounds(for: page)
            let rawText = (l.string ?? "")
                .replacingOccurrences(of: "\r", with: "")
                .replacingOccurrences(of: "\n", with: " ")
            let trimmed = rawText.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty { continue }
            let yTop = pageH - Double(b.origin.y + b.size.height)
            lines.append(LineItem(
                text: rawText,
                x: Double(b.origin.x),
                yTop: yTop,
                w: Double(b.size.width),
                h: Double(b.size.height)
            ))
            let range = NSRange(location: 0, length: trimmed.utf16.count)
            if figRegex.firstMatch(in: trimmed, options: [], range: range) != nil {
                hasFigureCaption = true
            }
        }
    }

    var renderPath: String? = nil
    if renderMode == "slides" || hasFigureCaption || (renderMode == "cover" && i == 0) {
        let scale: CGFloat = renderMode == "slides" ? 2.0 : 3.0
        let pxW = Int(box.width * scale)
        let pxH = Int(box.height * scale)
        if let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: pxW,
            pixelsHigh: pxH,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ) {
            NSGraphicsContext.saveGraphicsState()
            if let ctx = NSGraphicsContext(bitmapImageRep: rep) {
                NSGraphicsContext.current = ctx
                let cg = ctx.cgContext
                cg.setFillColor(NSColor.white.cgColor)
                cg.fill(CGRect(x: 0, y: 0, width: pxW, height: pxH))
                cg.scaleBy(x: scale, y: scale)
                page.draw(with: .mediaBox, to: cg)
            }
            NSGraphicsContext.restoreGraphicsState()
            let outFile = (renderDir as NSString).appendingPathComponent("page-\(i + 1).png")
            if let pngData = rep.representation(using: .png, properties: [:]) {
                try? pngData.write(to: URL(fileURLWithPath: outFile))
                renderPath = outFile
            }
        }
    }

    pagesOut.append(PageItem(
        pageNumber: i + 1,
        width: pageW,
        height: pageH,
        lines: lines,
        annotations: annots,
        renderedImagePath: renderPath
    ))
}

let output = DocOutput(
    title: metaTitle,
    author: metaAuthor,
    creationYear: creationYear,
    pageCount: doc.pageCount,
    pages: pagesOut
)

let encoder = JSONEncoder()
let data = try encoder.encode(output)
FileHandle.standardOutput.write(data)
"""

# Words that genuinely retain a hyphen across a line wrap
KEEP_HYPHEN_PREFIXES = {
    "non", "data", "physics", "multi", "high", "low", "long", "short", "finite",
    "out", "self", "pre", "post", "semi", "cross", "open", "gpu", "one",
    "two", "three", "2d", "3d", "s", "brute", "forward", "single",
    "steady", "energy", "time", "point", "grid", "real", "problem", "state",
    "curriculum", "coordinate", "transformer", "fourier", "quasi", "first",
    "second", "well", "full", "all", "mid", "sub", "inter", "re", "co", "de",
    "meta", "field", "flux", "near", "zero", "far", "over", "under",
    "phase", "polarisation", "wave", "transition", "ultra",
}
KEEP_HYPHEN_SUFFIXES = {
    "driven", "linear", "range", "difference", "plane", "topology", "informed",
    "pass", "domain", "max", "state", "based", "attention", "enabled", "frequency",
    "layer", "computed", "processed", "steps", "art", "dimensional", "scale",
    "size", "term", "time", "trained", "accurate", "consistent", "density",
    "resolution", "valued", "step", "wise", "aligned", "closure",
    "stable", "specific", "force", "unity", "dependent", "regularised",
    "constrained", "efficient", "throughput", "intensive", "accelerated",
    "free", "body", "world", "level", "classical", "volatile", "purpose",
    "source", "built", "upfront", "run", "fold", "localised", "normalised",
    "induced", "oriented", "varying", "like", "trivial", "intensity",
    "gradient", "fidelity", "mean", "squared", "film", "lifshitz", "gilbert", "stokes",
}

FIG_CAPTION_RE = re.compile(r"^Figure\s+([0-9]+|[A-Z](?:\.[0-9]+)?)\s*:")
SECTION_HEADING_RE = re.compile(r"^(\d+)\s+([A-Z][A-Z0-9\s\-/&,:]+)$")
SUBSECTION_HEADING_RE = re.compile(r"^(\d+\.\d+)\s+([A-Z].+)$")
APPENDIX_HEADING_RE = re.compile(r"^APPENDIX\s+([A-Z])\s*$")
REF_ITEM_RE = re.compile(r"^\[(\d+)\]\s*(.+)$")


def slug_to_id(slug: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-")


def fig_id_to_slug(fig_num: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", fig_num.lower())


def normalize_year_only(raw_val: Any, fallback: str = "2026") -> str:
    years = re.findall(r"\b((?:19|20)\d{2})\b", str(raw_val or ""))
    unique_years: list[str] = []
    for yr in years:
        if yr not in unique_years:
            unique_years.append(yr)
    if not unique_years:
        return fallback
    if len(unique_years) == 1:
        return unique_years[0]
    return f"{unique_years[0]} – {unique_years[-1]}"


def _normalize_external_links(raw: Any) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label") or "").strip()
        short_label = str(item.get("shortLabel") or "").strip()
        url = str(item.get("url") or "").strip()
        if label and url:
            entry: dict[str, str] = {"label": label, "url": url}
            if short_label:
                entry["shortLabel"] = short_label
            out.append(entry)
    return out


def clean_inline_artifacts(text: str) -> str:
    text = text.replace("£", "≤")
    text = text.replace("Vansteenkisteet al.", "Vansteenkiste et al.")
    text = text.replace("Jooset al.", "Joos et al.")
    text = text.replace("Bhattiet al.", "Bhatti et al.")
    text = re.sub(r"\s{2,}", " ", text)
    return text.strip()


def dehyphenate_and_join(lines: list[str]) -> str:
    if not lines:
        return ""
    acc = ""
    for raw in lines:
        part = raw.strip()
        if not part:
            continue
        if not acc:
            acc = part
            continue
        if acc.endswith("-") and not acc.endswith(" -"):
            m_prev = re.search(r"([A-Za-z0-9]+)-$", acc)
            m_next = re.match(r"^([A-Za-z0-9]+)", part)
            if m_prev and m_next:
                prev_tok = m_prev.group(1).lower()
                next_raw = m_next.group(1)
                next_tok = next_raw.lower()
                if prev_tok in KEEP_HYPHEN_PREFIXES or next_tok in KEEP_HYPHEN_SUFFIXES or next_raw[0].isupper():
                    acc = acc + part
                else:
                    acc = acc[:-1] + part
            else:
                acc = acc + part
        else:
            acc = acc + " " + part
    return clean_inline_artifacts(acc)


def enrich_inline_math(text: str) -> str:
    """Enhance clean physics variables and units with KaTeX inline $...$ notation."""
    # Preserve URLs by temporarily masking them
    urls: list[str] = []

    def mask_url(m: re.Match[str]) -> str:
        urls.append(m.group(0))
        return f"__URL_{len(urls) - 1}__"

    text = re.sub(r"https?://\S+", mask_url, text)

    # Known inequality & numeric expressions from Word Symbol font
    text = re.sub(
        r"400\s*nm\s*≤\s*Lx\s*≤\s*600\s*nm",
        r"$400\\ \\mathrm{nm} \\le L_x \\le 600\\ \\mathrm{nm}$",
        text,
    )
    text = re.sub(
        r"100\s*nm\s*≤\s*Ly\s*≤\s*200\s*nm",
        r"$100\\ \\mathrm{nm} \\le L_y \\le 200\\ \\mathrm{nm}$",
        text,
    )
    text = re.sub(
        r"-30\s*mT\s*≤\s*Bx\s*≤\s*30\s*mT",
        r"$-30\\ \\mathrm{mT} \\le B_x \\le 30\\ \\mathrm{mT}$",
        text,
    )
    text = re.sub(r"\b100\s*×\s*100\s*×\s*10\s*nm3\b", r"$100 \\times 100 \\times 10\\ \\mathrm{nm}^3$", text)
    text = re.sub(r"\b16\s*×\s*16\s*×\s*16\b", r"$16 \\times 16 \\times 16$", text)
    text = re.sub(r"\b64\s*×\s*64\b", r"$64 \\times 64$", text)

    # Specific multi-character physics symbols
    replacements = [
        (r"\bMs\s*=\s*([0-9]+)\s*kA/m\b", r"$M_s = \1\\ \\mathrm{kA/m}$"),
        (r"\bAex\s*=\s*([0-9]+)\s*pJ/m\b", r"$A_{\\mathrm{ex}} = \1\\ \\mathrm{pJ/m}$"),
        (r"\bLx\s*=\s*(-?[0-9.]+)\s*nm\b", r"$L_x = \1\\ \\mathrm{nm}$"),
        (r"\bLy\s*=\s*(-?[0-9.]+)\s*nm\b", r"$L_y = \1\\ \\mathrm{nm}$"),
        (r"\bBx\s*=\s*(-?[0-9.]+)\s*mT\b", r"$B_x = \1\\ \\mathrm{mT}$"),
        (r"\bL\s*=\s*([0-9.]+)\s*lex\b", r"$L = \1\\ l_{\\mathrm{ex}}$"),
        (r"\bL\s*=\s*([0-9.]+)\s*nm\b", r"$L = \1\\ \\mathrm{nm}$"),
        (r"\bd\s*=\s*([0-9.]+)\s*lex\b", r"$d = \1\\ l_{\\mathrm{ex}}$"),
        (r"\b([0-9.]+)\s*lex\b", r"$\1\\ l_{\\mathrm{ex}}$"),
        (r"\bz\s*=\s*([0-9.]+)\s*nm\b", r"$z = \1\\ \\mathrm{nm}$"),
        (r"\bz\s*=\s*0\b", r"$z = 0$"),
        (r"\bN\s*=\s*(\d+)\b", r"$N = \1$"),
        (r"\bxmin\b", r"$x_{\\min}$"),
        (r"\bxmax\b", r"$x_{\\max}$"),
        (r"\bmpred\b", r"$\\boldsymbol{m}_{\\mathrm{pred}}$"),
        (r"\bmtrue\b", r"$\\boldsymbol{m}_{\\mathrm{true}}$"),
        (r"\bmi\b", r"$\\boldsymbol{m}_i$"),
        (r"\bmx\b", r"$m_x$"),
        (r"\bmy\b", r"$m_y$"),
        (r"\bmz\b", r"$m_z$"),
        (r"\bLx\b", r"$L_x$"),
        (r"\bLy\b", r"$L_y$"),
        (r"\bBx\b", r"$B_x$"),
        (r"\bL2\b", r"$L_2$"),
        (r"\[-1,\s*1\]", r"$[-1, 1]$"),
    ]
    for pattern, repl in replacements:
        text = re.sub(pattern, repl, text)

    # Restore URLs
    for idx, url in enumerate(urls):
        text = text.replace(f"__URL_{idx}__", url)

    return text


def apply_page_annotations(page: dict[str, Any]) -> list[dict[str, Any]]:
    """Exclude lines inside Square redaction boxes and inject FreeText annotation lines."""
    redactions = [a for a in page["annotations"] if a["type"] == "Square"]
    freetexts = [a for a in page["annotations"] if a["type"] == "FreeText" and a["contents"].strip()]

    filtered: list[dict[str, Any]] = []
    for line in page["lines"]:
        cx = line["x"] + line["w"] * 0.5
        cy = line["yTop"] + line["h"] * 0.5
        is_redacted = False
        for r in redactions:
            if (r["x"] - 4 <= cx <= r["x"] + r["w"] + 4) and (r["yTop"] - 4 <= cy <= r["yTop"] + r["h"] + 4):
                is_redacted = True
                break
        if not is_redacted:
            filtered.append(line)

    for ft in freetexts:
        sublines = [s.strip() for s in ft["contents"].splitlines() if s.strip()]
        if not sublines:
            continue
        step_h = ft["h"] / max(len(sublines), 1)
        for idx, sl in enumerate(sublines):
            filtered.append({
                "text": sl,
                "x": ft["x"],
                "yTop": ft["yTop"] + idx * step_h,
                "w": ft["w"],
                "h": step_h,
                "fromFreeText": True,
            })

    return filtered


def detect_page_columns(lines: list[dict[str, Any]], page_w: float, page_h: float) -> bool:
    """Return True if page uses a 2-column body layout."""
    mid = page_w * 0.5
    left_count = 0
    right_count = 0
    wide_count = 0
    for l in lines:
        if l["yTop"] > page_h - 60:
            continue
        if l["w"] > page_w * 0.52 and l["x"] < mid - 30 and (l["x"] + l["w"]) > mid + 30:
            wide_count += 1
        elif (l["x"] + l["w"]) <= mid + 12:
            left_count += 1
        elif l["x"] >= mid - 12:
            right_count += 1
    return left_count >= 5 and right_count >= 5


def assign_column(line: dict[str, Any], page_w: float, two_col: bool) -> str:
    if not two_col:
        return "full"
    mid = page_w * 0.5
    if line["w"] > page_w * 0.52 and line["x"] < mid - 25 and (line["x"] + line["w"]) > mid + 25:
        return "full"
    cx = line["x"] + line["w"] * 0.5
    if cx < mid:
        return "left"
    return "right"


def is_page_number_line(line: dict[str, Any], page_w: float, page_h: float) -> bool:
    txt = line["text"].strip()
    if line["yTop"] > page_h - 70 and re.fullmatch(r"\d{1,3}", txt):
        cx = line["x"] + line["w"] * 0.5
        if abs(cx - page_w * 0.5) < 40:
            return True
    return False


def crop_and_trim_figure(
    page_img: Image.Image,
    x0_pt: float,
    y0_pt: float,
    x1_pt: float,
    y1_pt: float,
    page_w_pt: float,
    page_h_pt: float,
    out_path: Path,
    pad_bottom: int = 24,
) -> tuple[int, int]:
    img_w, img_h = page_img.size
    sx = img_w / page_w_pt
    sy = img_h / page_h_pt

    px0 = max(0, int(round(x0_pt * sx)))
    py0 = max(0, int(round(y0_pt * sy)))
    px1 = min(img_w, int(round(x1_pt * sx)))
    py1 = min(img_h, int(round(y1_pt * sy)))

    if px1 <= px0 + 10 or py1 <= py0 + 10:
        raise ValueError(f"Degenerate figure crop box: {(px0, py0, px1, py1)}")

    cropped = page_img.crop((px0, py0, px1, py1)).convert("RGB")

    # Trim solid near-white outer margin using ImageChops against white background
    bg = Image.new("RGB", cropped.size, (255, 255, 255))
    diff = ImageChops.difference(cropped, bg)
    # Threshold faint anti-aliasing noise
    gray = diff.convert("L").point(lambda p: 255 if p > 10 else 0)
    bbox = gray.getbbox()
    if bbox:
        pad = 24
        tx0 = max(0, bbox[0] - pad)
        ty0 = max(0, bbox[1] - pad)
        tx1 = min(cropped.width, bbox[2] + pad)
        ty1 = min(cropped.height, bbox[3] + max(pad, pad_bottom))
        cropped = cropped.crop((tx0, ty0, tx1, ty1))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    cropped.save(out_path, format="PNG", optimize=True)
    return cropped.size


def detect_figures_and_mask_plot_text(
    pages: list[dict[str, Any]],
    slug: str,
    meta_override: dict[str, Any],
) -> tuple[dict[str, dict[str, Any]], set[tuple[int, int]]]:
    """
    Find all Figure captions across pages, crop high-DPI PNGs into assets/works/<slug>/,
    and return (figures_by_id, suppressed_line_keys) where suppressed_line_keys marks
    lines consumed as figure graphics or figure captions.
    """
    figures_by_id: dict[str, dict[str, Any]] = {}
    suppressed_lines: set[tuple[int, int]] = set()
    assets_out_dir = ASSETS_WORKS_DIR / slug

    # Clear previously generated fig-*.png for this slug so stale crops do not linger
    if assets_out_dir.exists():
        for old_fig in assets_out_dir.glob("fig-*.png"):
            old_fig.unlink()

    for page in pages:
        pnum = page["pageNumber"]
        page_w = page["width"]
        page_h = page["height"]
        lines = page["cleanLines"]
        two_col = page["twoCol"]

        # Assign index to each line for suppression tracking
        for idx, l in enumerate(lines):
            l["_idx"] = idx
            l["_col"] = assign_column(l, page_w, two_col)

        # Find all caption start lines
        cap_starts: list[dict[str, Any]] = []
        for l in lines:
            txt = l["text"].strip()
            if FIG_CAPTION_RE.match(txt):
                cap_starts.append(l)

        if not cap_starts:
            continue

        render_path = page.get("renderedImagePath")
        if not render_path or not Path(render_path).exists():
            continue
        page_img = Image.open(render_path)

        # Group captions by column and sort top-to-bottom
        cap_starts.sort(key=lambda item: (0 if item["_col"] in ("full", "left") else 1, item["yTop"]))

        # Track the bottom of each caption so stacked figures in the same column don't collide
        col_prev_caption_bottom: dict[str, float] = {"left": 38.0, "right": 38.0, "full": 38.0}

        # Find full-width heading bottoms on 1-col pages (e.g., APPENDIX A/B/C)
        for cap_start in cap_starts:
            txt = cap_start["text"].strip()
            m = FIG_CAPTION_RE.match(txt)
            assert m is not None
            fig_num = m.group(1)
            fig_norm = fig_id_to_slug(fig_num)
            col = cap_start["_col"]

            # Determine column x-bounds (generous outer page margins so rotated colorbar labels never clip)
            if col == "left":
                col_x0, col_x1 = 26.0, page_w * 0.5 - 2.0
            elif col == "right":
                col_x0, col_x1 = page_w * 0.5 + 2.0, page_w - 26.0
            else:
                col_x0, col_x1 = 26.0, page_w - 26.0

            # Gather contiguous caption lines belonging to this caption
            col_lines = sorted(
                [l for l in lines if l["_col"] == col],
                key=lambda item: item["yTop"],
            )
            start_pos = col_lines.index(cap_start)
            cap_lines = [cap_start]
            prev_y = cap_start["yTop"]
            prev_h = cap_start["h"]
            for nxt in col_lines[start_pos + 1:]:
                ntxt = nxt["text"].strip()
                if FIG_CAPTION_RE.match(ntxt):
                    break
                if SECTION_HEADING_RE.match(ntxt) or SUBSECTION_HEADING_RE.match(ntxt) or APPENDIX_HEADING_RE.match(ntxt):
                    break
                if is_page_number_line(nxt, page_w, page_h):
                    break
                # Caption lines have tight vertical gap, aligned left margin, and consistent font size
                gap = nxt["yTop"] - (prev_y + prev_h)
                has_indent = (nxt["x"] - cap_start["x"]) > 12.0
                # On 2-column pages captions are ~14.3pt vs body ~15.6pt; on 1-col pages superscripts can make h ~17.9pt
                font_jump = two_col and (nxt["h"] - cap_start["h"]) > 0.75
                if gap > 5.2 or (has_indent and gap > 2.5) or font_jump or abs(nxt["h"] - cap_start["h"]) > 2.2:
                    break
                cap_lines.append(nxt)
                prev_y = nxt["yTop"]
                prev_h = nxt["h"]

            for cl in cap_lines:
                suppressed_lines.add((pnum, cl["_idx"]))

            cap_bottom = max(cl["yTop"] + cl["h"] for cl in cap_lines)

            # Determine graphic crop yBottom and yTop
            y_bottom = cap_start["yTop"] - 3.0
            axis_label_lines = [
                l for l in lines
                if l["yTop"] < cap_start["yTop"]
                and (cap_start["yTop"] - (l["yTop"] + l["h"])) < 24.0
                and (col == "full" or l["_col"] == col)
                and (
                    re.search(r"(Cube Size|x \(nm\)|y \(nm\)|Bext|Reduced Dimension|units of)", l["text"].strip())
                    or (l["h"] < 13.8 and l["w"] < 190.0)
                )
            ]
            if axis_label_lines:
                max_axis_bottom = max(al["yTop"] + al["h"] for al in axis_label_lines)
                y_bottom = min(cap_start["yTop"] - 0.5, max(y_bottom, max_axis_bottom + 2.5))
            if slug == "mphys_thesis" and fig_num == "1":
                y_bottom = max(y_bottom, cap_start["yTop"] - 0.5)
            # Check for subfigure labels like "(a) (b)" directly above caption
            sublabel_lines = [
                l for l in lines
                if l["yTop"] < cap_start["yTop"]
                and (cap_start["yTop"] - (l["yTop"] + l["h"])) < 22.0
                and re.fullmatch(r"(?:\([a-z]\)\s*){1,4}", l["text"].strip())
                and (col == "full" or l["_col"] == col)
            ]
            if sublabel_lines:
                for sl in sublabel_lines:
                    suppressed_lines.add((pnum, sl["_idx"]))
                # Keep (a)/(b) inside or exclude? Actually keeping (a) (b) inside graphic or trimming above it:
                # Keeping (a)/(b) inside the figure graphic matches the paper cleanly!
                y_bottom = max(sl["yTop"] + sl["h"] for sl in sublabel_lines) + 2.0

            # Find nearest non-plot body/heading/previous-caption boundary above y_bottom
            y_top = col_prev_caption_bottom.get(col, 38.0)

            # On 1-col pages, check headings (APPENDIX A, ACKNOWLEDGEMENTS, etc.)
            for l in lines:
                l_bottom = l["yTop"] + l["h"]
                if l_bottom > y_bottom - 12.0:
                    continue
                if col != "full" and l["_col"] != col and l["_col"] != "full":
                    continue
                ltxt = l["text"].strip()
                is_heading = bool(
                    SECTION_HEADING_RE.match(ltxt)
                    or SUBSECTION_HEADING_RE.match(ltxt)
                    or APPENDIX_HEADING_RE.match(ltxt)
                    or ltxt in ("ACKNOWLEDGEMENTS", "REFERENCES")
                )
                # Body prose line in this column: wide enough or ends/continues a sentence and normal body font height (~15.4pt)
                is_body_prose = (
                    (col != "full" and l["w"] > 175.0 and abs(l["x"] - (57.2 if col == "left" else 305.1)) < 45.0)
                    or (col != "full" and l["x"] > (90.0 if col == "left" else 335.0) and l["w"] > 150.0)
                    or (col == "full" and l["w"] > 280.0)
                    or (col != "full" and l["w"] > 80.0 and l["h"] > 15.0 and not re.search(r"^\d", ltxt) and re.search(r"[a-z]{4,}", ltxt) and ("." in ltxt or "," in ltxt))
                )
                # Exclude small matplotlib plot titles / axis labels like "Ground Truth (MuMax3)" or "Out-of-Plane mz"
                looks_like_plot_label = bool(
                    re.search(r"(Ground Truth|PINN|Absolute [Ee]rror|Out-of-Plane|Total Energy|Exchange Energy|Curriculum|Longitudinal|Transverse|x \(nm\)|y \(nm\)|Bext|Cube Size|Reduced Dimension)", ltxt)
                    or re.fullmatch(r"[\d.\-\s]+", ltxt)
                    or (l["h"] < 13.8 and l["w"] < 190.0)
                )
                if (is_heading or (is_body_prose and not looks_like_plot_label)) and l_bottom > y_top:
                    y_top = l_bottom + 4.0

            # Suppress any embedded plot text inside the figure graphic bounding box
            for l in lines:
                cx = l["x"] + l["w"] * 0.5
                cy = l["yTop"] + l["h"] * 0.5
                if (col_x0 - 6 <= cx <= col_x1 + 6) and (y_top - 4 <= cy <= y_bottom + 2):
                    if not (
                        SECTION_HEADING_RE.match(l["text"].strip())
                        or SUBSECTION_HEADING_RE.match(l["text"].strip())
                        or APPENDIX_HEADING_RE.match(l["text"].strip())
                    ):
                        suppressed_lines.add((pnum, l["_idx"]))

            col_prev_caption_bottom[col] = cap_bottom + 1.5

            out_filename = f"fig-{fig_norm}.png"
            out_path = assets_out_dir / out_filename
            crop_w, crop_h = crop_and_trim_figure(
                page_img,
                col_x0,
                y_top,
                col_x1,
                y_bottom,
                page_w,
                page_h,
                out_path,
                pad_bottom=32 if (slug == "mphys_thesis" and fig_num == "1") else 24,
            )

            raw_caption = dehyphenate_and_join([cl["text"] for cl in cap_lines])
            # Strip leading "Figure X:" prefix from caption text
            caption_body = re.sub(r"^Figure\s+(?:[0-9]+|[A-Z](?:\.[0-9]+)?)\s*:\s*", "", raw_caption).strip()
            caption_body = enrich_inline_math(caption_body)

            fig_label = f"Figure {fig_num}"
            figures_by_id[fig_num] = {
                "type": "figure",
                "id": f"fig-{fig_norm}",
                "number": fig_num,
                "label": fig_label,
                "caption": caption_body,
                "src": f"./assets/works/{slug}/{out_filename}",
                "width": crop_w,
                "height": crop_h,
                "page": pnum,
            }

    return figures_by_id, suppressed_lines


def find_equation_blocks(
    ordered_lines: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], set[int]]:
    """
    Identify Word-exported display equations in ordered_lines (indicated by trailing `(1)`, `(2)`, etc.
    and/or Cambria Math glyph corruption) and map them cleanly to crisp LaTeX blocks.
    Returns (blocks_stream, consumed_indices).
    """
    # Known canonical equations for MPhys thesis (and generic fallback for other PDFs)
    CANONICAL_EQUATIONS = {
        "1": {
            "latex": r"\frac{d\boldsymbol{M}}{dt} = -\gamma\,\boldsymbol{M} \times \boldsymbol{H}_{\mathrm{eff}} + \alpha\,\boldsymbol{M} \times \frac{d\boldsymbol{M}}{dt}",
            "caption": "Landau–Lifshitz–Gilbert (LLG) equation governing magnetisation precession and damping.",
        },
        "2": {
            "latex": r"L_2 = \frac{\left\|\boldsymbol{m}_{\mathrm{pred}} - \boldsymbol{m}_{\mathrm{true}}\right\|_2}{\left\|\boldsymbol{m}_{\mathrm{true}}\right\|_2}",
            "caption": "Spatial relative L₂ error norm across the discrete magnetisation grid.",
        },
        "3": {
            "latex": r"\mathrm{Cos\ sim} = \frac{1}{N}\sum_{i=1}^{N} \frac{\boldsymbol{m}_{\mathrm{pred},i} \cdot \boldsymbol{m}_{\mathrm{true},i}}{\left\|\boldsymbol{m}_{\mathrm{pred},i}\right\|_2 \left\|\boldsymbol{m}_{\mathrm{true},i}\right\|_2}",
            "caption": "Spatial average cosine similarity across N discrete grid coordinates.",
        },
        "4": {
            "latex": r"x_{\mathrm{norm}} = 2\left(\frac{x - x_{\min}}{x_{\max} - x_{\min}}\right) - 1",
            "caption": "Min–max normalisation mapping physical input coordinates and fields to [-1, 1].",
        },
    }

    consumed: set[int] = set()
    eq_markers: dict[int, dict[str, Any]] = {}

    for idx, line in enumerate(ordered_lines):
        if idx in consumed:
            continue
        txt = line["text"].strip()
        # Look for equation number markers like "(1)" or "... (1)"
        m_end = re.search(r"\((\d+)\)$", txt)
        if not m_end:
            continue
        eq_num = m_end.group(1)
        # Ensure it's not a prose parenthetical like "(2)" inside a sentence
        # Display equations either are standalone "(2)" / "(3)" / "(4)" or have symbol corruption / centered x
        is_display_eq = False
        if txt == f"({eq_num})":
            is_display_eq = True
        elif any(ch in txt for ch in ("=", "−", "×", "∙", "‖", "!", "&", "*")):
            is_display_eq = True

        if not is_display_eq:
            continue

        # Gather preceding lines that belong to the same broken math stack
        eq_indices = [idx]
        j = idx - 1
        while j >= 0 and (idx - j) <= 4:
            if j in consumed:
                break
            ptxt = ordered_lines[j]["text"].strip()
            # Never cross into another equation marker or normal English prose
            if (
                re.search(r"\(\d+\)$", ptxt)
                or re.search(r"[a-z]{4,}.*[.:]$", ptxt)
                or SECTION_HEADING_RE.match(ptxt)
                or SUBSECTION_HEADING_RE.match(ptxt)
                or (len(ptxt) > 34 and re.search(r"\b(the|and|for|with|that|this|are|were|from|respectively|defined)\b", ptxt.lower()))
            ):
                break
            if (
                len(ptxt) <= 32
                or any(ch in ptxt for ch in ("=", "−", "×", "∙", "‖", "!", "&", "*", "/", ">", "?", "0", "9", ":", "$", "%"))
            ):
                eq_indices.append(j)
                j -= 1
            else:
                break

        # Consume math denominator / Cambria fragments immediately after "(N)"
        k = idx + 1
        while k < len(ordered_lines) and k <= idx + 6:
            ntxt = ordered_lines[k]["text"].strip()
            if (
                re.search(r"\(\d+\)$", ntxt)
                or ntxt.lower().startswith("where ")
                or ntxt.lower().startswith("here,")
                or SECTION_HEADING_RE.match(ntxt)
                or SUBSECTION_HEADING_RE.match(ntxt)
                or len(ntxt) > 38
                or re.search(r"\b(where|here|the|and|this|figure|systematic)\b", ntxt.lower())
            ):
                break
            # Vertical proximity check within same column
            same_col = ordered_lines[k].get("_col") == line.get("_col") and ordered_lines[k].get("_page") == line.get("_page")
            if not same_col or (ordered_lines[k]["yTop"] - line["yTop"]) > 68:
                break
            if len(ntxt) <= 32 and any(ch in ntxt for ch in ("‖", "∙", "*", ".", "-", "+", "=", "$", "%", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ":")):
                eq_indices.append(k)
                k += 1
            else:
                break

        for ei in eq_indices:
            consumed.add(ei)

        anchor = min(eq_indices)
        canon = CANONICAL_EQUATIONS.get(eq_num)
        eq_markers[anchor] = {
            "type": "equation",
            "number": eq_num,
            "label": f"Equation ({eq_num})",
            "latex": canon["latex"] if canon else clean_inline_artifacts(" ".join(ordered_lines[k]["text"].strip() for k in sorted(eq_indices))),
            "caption": canon["caption"] if canon else "",
        }

    return eq_markers, consumed


def clean_llg_variable_sentence(text: str) -> str:
    """Fix the Cambria Math inline symbols in the Eq. (1) variable explanation sentence."""
    if "gyromagnetic ratio" in text and "damping constant" in text:
        return (
            r"Here, $\gamma$ is the gyromagnetic ratio, $\alpha$ the damping constant, "
            r"$\boldsymbol{M}$ the normalised magnetisation, and $\boldsymbol{H}_{\mathrm{eff}}$ "
            r"the effective field. This non-linear partial differential equation (PDE) dictates how "
            r"a magnetic moment precesses and relaxes towards equilibrium in the presence of an "
            r"effective magnetic field [3]."
        )
    return text


def parse_pdf_work(slug: str, pdf_path: Path, meta_override: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    with tempfile.TemporaryDirectory() as tmpdir:
        proc = subprocess.run(
            ["swift", "-", str(pdf_path), tmpdir],
            input=SWIFT_EXTRACTOR,
            text=True,
            capture_output=True,
            check=True,
        )
        raw_doc = json.loads(proc.stdout)

        pages = raw_doc["pages"]
        for page in pages:
            page["cleanLines"] = [
                l for l in apply_page_annotations(page)
                if not is_page_number_line(l, page["width"], page["height"])
            ]
            page["twoCol"] = detect_page_columns(page["cleanLines"], page["width"], page["height"])

        # Step 1: Extract high-DPI figures & identify caption/plot lines to exclude from prose
        figures_by_id, suppressed_lines = detect_figures_and_mask_plot_text(pages, slug, meta_override)

        # Step 2: Front-matter extraction from Page 1
        p1 = pages[0]
        p1_lines = sorted(
            [l for idx, l in enumerate(p1["cleanLines"]) if (1, idx) not in suppressed_lines],
            key=lambda item: item["yTop"],
        )

        # Find first major numbered section heading on page 1
        first_sec_y = p1["height"]
        for l in p1_lines:
            if SECTION_HEADING_RE.match(l["text"].strip()):
                first_sec_y = l["yTop"]
                break

        front_lines = [l for l in p1_lines if l["yTop"] < first_sec_y - 2]

        title = ""
        venue = ""
        authors: list[str] = []
        supervisors = ""
        abstract_lines: list[str] = []
        in_abstract = False

        for l in front_lines:
            t = l["text"].strip()
            if not t:
                continue
            if not in_abstract and t.startswith("Abstract."):
                in_abstract = True
                after = t[len("Abstract."):].strip()
                if after:
                    abstract_lines.append(after)
                continue
            if in_abstract:
                abstract_lines.append(t)
                continue
            if not title and l["h"] >= 17.5:
                title = clean_inline_artifacts(t)
            elif re.search(r"Supervisors?\s*:", t, re.I):
                supervisors = clean_inline_artifacts(t)
            elif re.search(r"(Department|University|Institute|College|Oxford|Cambridge|Imperial|School)", t, re.I):
                venue = clean_inline_artifacts(t)
            elif l.get("fromFreeText"):
                authors.append(clean_inline_artifacts(t))
            elif not title:
                title = clean_inline_artifacts(t)
            elif not venue:
                venue = clean_inline_artifacts(t)
            else:
                authors.append(clean_inline_artifacts(t))

        if not title:
            title = meta_override.get("title") or raw_doc.get("title") or slug.replace("_", " ").title()
        if not authors:
            raw_author = (raw_doc.get("author") or "").strip()
            authors = [raw_author] if raw_author else ["Aaditya Deshmukh"]

        abstract_text = enrich_inline_math(dehyphenate_and_join(abstract_lines))
        if slug == "mphys_thesis":
            abstract_text = abstract_text.replace(
                "Modern computational methods for solving differential equations rely on computationally expensive numerical approximations.",
                "Classical differential-equation solvers rely on computationally expensive numerical approximations.",
            )
        year = str(meta_override.get("year") or raw_doc.get("creationYear") or "2026")

        # Step 3: Build globally ordered stream of non-figure body lines across all pages
        ordered_lines: list[dict[str, Any]] = []
        for page in pages:
            pnum = page["pageNumber"]
            lines = page["cleanLines"]
            two_col = page["twoCol"]
            body_candidates = []
            for idx, l in enumerate(lines):
                if (pnum, idx) in suppressed_lines:
                    continue
                if pnum == 1 and l["yTop"] < first_sec_y - 2:
                    continue
                col = assign_column(l, page["width"], two_col)
                col_rank = 0 if col == "full" else (1 if col == "left" else 2)
                l_copy = dict(l)
                l_copy["_page"] = pnum
                l_copy["_col"] = col
                l_copy["_colRank"] = col_rank
                body_candidates.append(l_copy)

            body_candidates.sort(key=lambda item: (item["_colRank"], item["yTop"]))
            ordered_lines.extend(body_candidates)

        # Merge split subsection number lines like standalone "6.2" followed by "Significance to the Wider Field"
        merged_lines: list[dict[str, Any]] = []
        skip_next = False
        for li, l in enumerate(ordered_lines):
            if skip_next:
                skip_next = False
                continue
            if re.fullmatch(r"\d+\.\d+", l["text"].strip()) and li + 1 < len(ordered_lines):
                nxt = ordered_lines[li + 1]
                combined = dict(l)
                combined["text"] = f"{l['text'].strip()} {nxt['text'].strip()}"
                combined["h"] = max(l["h"], nxt["h"])
                merged_lines.append(combined)
                skip_next = True
            else:
                merged_lines.append(l)
        ordered_lines = merged_lines

        # Step 4: Detect display equations in ordered_lines
        eq_markers, eq_consumed = find_equation_blocks(ordered_lines)

        # Step 5: Segment ordered_lines into sections, subsections, paragraphs, equations, references, appendices
        sections: list[dict[str, Any]] = []
        references: list[dict[str, str]] = []
        acknowledgements: list[str] = []

        current_section: dict[str, Any] | None = None
        current_mode = "body"  # 'body' | 'references' | 'acknowledgements' | 'appendix'
        para_buffer: list[dict[str, Any]] = []
        ref_buffer: list[str] = []
        ref_num_cur: str | None = None

        def ensure_section(sec_id: str, number: str, heading: str, level: int = 2) -> dict[str, Any]:
            sec = {
                "id": sec_id,
                "number": number,
                "title": heading,
                "level": level,
                "blocks": [],
            }
            sections.append(sec)
            return sec

        def flush_paragraph() -> None:
            nonlocal para_buffer
            if not para_buffer:
                return
            joined = dehyphenate_and_join([item["text"] for item in para_buffer])
            joined = clean_llg_variable_sentence(joined)
            joined = enrich_inline_math(joined)
            if current_mode == "acknowledgements":
                acknowledgements.append(joined)
            elif current_section is not None and joined:
                # Merge if previous block in same section was an incomplete sentence across a column/page break
                blocks = current_section["blocks"]
                if (
                    blocks
                    and blocks[-1]["type"] == "paragraph"
                    and not re.search(r"[.!?:]$", blocks[-1]["text"].rstrip())
                    and re.match(r"^[a-z(\[]", joined)
                ):
                    prev_text = blocks[-1]["text"].rstrip()
                    if prev_text.endswith("-"):
                        blocks[-1]["text"] = prev_text[:-1] + joined
                    else:
                        blocks[-1]["text"] = prev_text + " " + joined
                else:
                    blocks.append({"type": "paragraph", "text": joined})
            para_buffer = []

        def flush_reference() -> None:
            nonlocal ref_buffer, ref_num_cur
            if ref_num_cur is not None and ref_buffer:
                full_ref = dehyphenate_and_join(ref_buffer)
                # Fix broken URL line-wrap spaces like "https://www.ctcms.nist.gov/~rdm/mumag. org.html"
                full_ref = re.sub(r"(https?://\S+)\.\s+(org\.html\S*)", r"\1.\2", full_ref)
                # Split any secondary [N] entry concatenated onto the same line
                parts = re.split(r"\s+(?=\[\d+\]\s+)", full_ref)
                for p_idx, part in enumerate(parts):
                    if p_idx == 0:
                        references.append({"number": ref_num_cur, "text": part.strip()})
                    else:
                        m_sub_ref = REF_ITEM_RE.match(part.strip())
                        if m_sub_ref:
                            references.append({"number": m_sub_ref.group(1), "text": m_sub_ref.group(2).strip()})
            ref_buffer = []
            ref_num_cur = None

        for idx, line in enumerate(ordered_lines):
            if idx in eq_markers:
                flush_paragraph()
                if current_section is not None:
                    current_section["blocks"].append(eq_markers[idx])
            if idx in eq_consumed:
                continue

            txt = line["text"].strip()
            if not txt:
                continue

            # Check Acknowledgements
            if txt == "ACKNOWLEDGEMENTS":
                flush_paragraph()
                flush_reference()
                current_mode = "acknowledgements"
                continue

            # Check Appendix Heading
            m_app = APPENDIX_HEADING_RE.match(txt)
            if m_app:
                flush_paragraph()
                flush_reference()
                app_letter = m_app.group(1)
                current_mode = "appendix"
                app_titles = {
                    "A": "Appendix A — MuMax3 Classical Benchmarks",
                    "B": "Appendix B — Curriculum Learning Visualisation",
                    "C": "Appendix C — Neural Network & FNO Architectures",
                }
                app_title = app_titles.get(app_letter, f"Appendix {app_letter}") if slug == "mphys_thesis" else f"Appendix {app_letter}"
                current_section = ensure_section(
                    f"appendix-{app_letter.lower()}",
                    f"Appendix {app_letter}",
                    app_title,
                    level=2,
                )
                continue

            # Check Major Numbered Heading (e.g., "1 INTRODUCTION", "7 REFERENCES")
            m_sec = SECTION_HEADING_RE.match(txt)
            if m_sec and line["h"] >= 16.2:
                flush_paragraph()
                flush_reference()
                sec_num = m_sec.group(1)
                sec_title = m_sec.group(2).strip().title()
                sec_title = (
                    sec_title.replace("Mlp", "MLP")
                    .replace("Llg", "LLG")
                    .replace("Pde", "PDE")
                    .replace("Fno", "FNO")
                )
                if "REFERENCE" in m_sec.group(2).upper():
                    current_mode = "references"
                    current_section = None
                else:
                    current_mode = "body"
                    current_section = ensure_section(
                        f"sec-{sec_num}-{slug_to_id(sec_title)}",
                        sec_num,
                        sec_title,
                        level=2,
                    )
                continue

            # Check Subsection Heading (e.g., "1.1 LLG Equation")
            m_sub = SUBSECTION_HEADING_RE.match(txt)
            if m_sub and (
                line["h"] >= 15.6
                or (len(txt) <= 46 and not txt.endswith("."))
            ):
                flush_paragraph()
                sub_num = m_sub.group(1)
                sub_title = clean_inline_artifacts(m_sub.group(2).strip())
                if slug == "mphys_thesis" and sub_title == "This Report":
                    sub_title = "Report Structure"
                current_section = ensure_section(
                    f"sec-{sub_num.replace('.', '-')}-{slug_to_id(sub_title)}",
                    sub_num,
                    sub_title,
                    level=3,
                )
                continue

            if current_mode == "references":
                m_ref = REF_ITEM_RE.match(txt)
                if m_ref:
                    flush_reference()
                    ref_num_cur = m_ref.group(1)
                    ref_buffer = [m_ref.group(2)]
                else:
                    ref_buffer.append(txt)
                continue

            # Detect new paragraph start (first-line indent or vertical gap > 6pt)
            col_base_x = 57.2 if line["_col"] in ("left", "full") else 305.1
            is_indented = (line["x"] - col_base_x) > 16.0
            if para_buffer:
                prev = para_buffer[-1]
                same_col = prev["_page"] == line["_page"] and prev["_col"] == line["_col"]
                v_gap = (line["yTop"] - (prev["yTop"] + prev["h"])) if same_col else 0.0
                if not same_col or is_indented or v_gap > 6.0:
                    flush_paragraph()

            para_buffer.append(line)

        flush_paragraph()
        flush_reference()

        # Step 6: Insert all 20 figures cleanly into their narrative positions
        placed_figs: set[str] = set()

        # Place Appendix figures directly inside matching Appendix sections
        for sec in sections:
            if sec["id"] == "appendix-a":
                for fn in ("A.1", "A.2", "A.3", "A.4"):
                    if fn in figures_by_id:
                        sec["blocks"].append(figures_by_id[fn])
                        placed_figs.add(fn)
            elif sec["id"] == "appendix-b" and "B" in figures_by_id:
                sec["blocks"].append(figures_by_id["B"])
                placed_figs.add("B")
            elif sec["id"] == "appendix-c" and "C" in figures_by_id:
                sec["blocks"].append(figures_by_id["C"])
                placed_figs.add("C")

        # Place numbered Figures 1..14 right after the paragraph where they are first cited
        for sec in sections:
            if sec["id"].startswith("appendix-"):
                continue
            new_blocks: list[dict[str, Any]] = []
            for blk in sec["blocks"]:
                new_blocks.append(blk)
                if blk["type"] == "paragraph":
                    cited = re.findall(r"\b(?:Fig\.|Figure)\s+(\d+)\b", blk["text"])
                    for fnum in cited:
                        if fnum in figures_by_id and fnum not in placed_figs:
                            new_blocks.append(figures_by_id[fnum])
                            placed_figs.add(fnum)
            sec["blocks"] = new_blocks

        # Fallback: attach any remaining unplaced figures to the last body section
        remaining = [f for k, f in figures_by_id.items() if k not in placed_figs]
        if remaining and sections:
            for f in remaining:
                sections[-1]["blocks"].append(f)

        # Compute word count & reading time
        total_words = len(abstract_text.split())
        for sec in sections:
            for blk in sec["blocks"]:
                if blk["type"] == "paragraph":
                    total_words += len(blk["text"].split())
                elif blk["type"] == "figure":
                    total_words += len(blk.get("caption", "").split())
        reading_mins = max(1, round(total_words / 210))

        # Apply optional meta.json overrides cleanly
        title = meta_override.get("title", title)
        authors = meta_override.get("authors", authors)
        venue = meta_override.get("venue", venue or "University of Oxford")
        year = normalize_year_only(meta_override.get("year") or year, "2026")
        date_str = normalize_year_only(meta_override.get("date") or year, year)
        abstract_text = meta_override.get("abstract", abstract_text)

        category_str = meta_override.get(
            "category",
            "Scientific Machine Learning" if "thesis" in slug else "Technical Monograph",
        )
        sublabel_str = meta_override.get(
            "sublabel",
            "Micromagnetics" if "thesis" in slug else "Technical Note",
        )
        placard_label_str = meta_override.get(
            "placardLabel",
            "Scientific ML — Micromagnetics" if "thesis" in slug else "",
        )
        short_title_str = meta_override.get(
            "shortTitle",
            "Neural Operators for Micromagnetics" if slug == "mphys_thesis" else title,
        )
        tags = meta_override.get("tags", [
            "Neural Operators",
            "Non-Linear PDEs",
            "Scientific ML",
            "Micromagnetics",
        ])
        metrics = meta_override.get(
            "metrics",
            [
                {"label": "Inference Speedup", "value": "1000×", "detail": "Forward-pass speedup over MuMax3"},
                {"label": "SP3 Relative Error", "value": "1.29%", "detail": "Fourier Neural Operator vs MuMax3"},
                {"label": "SP4 Relative Error", "value": "2.25%", "detail": "Dynamic magnetisation switching"},
                {"label": "Training Time", "value": "Minutes", "detail": "FNO vs multi-hour coordinate MLP"},
            ]
            if slug == "mphys_thesis" else [],
        )

        toc: list[dict[str, Any]] = [{"id": "section-abstract", "number": "", "title": "Abstract", "level": 2}]
        for sec in sections:
            toc.append({
                "id": sec["id"],
                "number": sec["number"],
                "title": sec["title"],
                "level": sec["level"],
            })
        if acknowledgements:
            toc.append({"id": "section-acknowledgements", "number": "", "title": "Acknowledgements", "level": 2})
        if references:
            toc.append({"id": "section-references", "number": "7", "title": "References", "level": 2})

        external_links = _normalize_external_links(meta_override.get("externalLinks"))
        external_links_label = str(meta_override.get("externalLinksLabel") or "").strip()

        article_doc = {
            "slug": slug,
            "title": title,
            "shortTitle": short_title_str,
            "authors": authors,
            "date": date_str,
            "year": year,
            "venue": venue,
            "supervisors": supervisors,
            "category": category_str,
            "sublabel": sublabel_str,
            "abstractLabel": meta_override.get("abstractLabel", "Abstract"),
            "readingTime": f"{reading_mins} min read",
            "wordCount": total_words,
            "tags": tags,
            "metrics": metrics,
            "abstract": abstract_text,
            "toc": toc,
            "sections": sections,
            "acknowledgements": acknowledgements,
            "references": references,
            "figures": list(figures_by_id.values()),
        }
        if placard_label_str:
            article_doc["placardLabel"] = placard_label_str
        if "featured" in meta_override:
            article_doc["featured"] = bool(meta_override["featured"])
        if external_links:
            article_doc["externalLinks"] = external_links
            if external_links_label:
                article_doc["externalLinksLabel"] = external_links_label

        default_summary = (
            "Evaluated coordinate MLPs and Fourier Neural Operators against MuMax3 for the Landau–Lifshitz–Gilbert equation, matching standard micromagnetic benchmarks in milliseconds."
            if slug == "mphys_thesis"
            else (abstract_text.split(". ")[0] + "." if ". " in abstract_text else abstract_text[:220])
        )
        summary_snippet = meta_override.get("summary") or default_summary

        content_entry_patch = {
            "slug": slug,
            "title": title,
            "shortTitle": short_title_str,
            "authors": authors,
            "category": category_str,
            "sublabel": sublabel_str,
            "status": meta_override.get("status", ""),
            "date": date_str,
            "year": year,
            "venue": venue,
            "supervisors": supervisors,
            "abstractLabel": meta_override.get("abstractLabel", "Abstract"),
            "readingTime": f"{reading_mins} min read",
            "tags": tags,
            "abstract": abstract_text,
            "summary": summary_snippet,
            "articleDataUrl": f"./data/works/{slug}.json",
            "documentUrl": "",
        }
        if placard_label_str:
            content_entry_patch["placardLabel"] = placard_label_str
        if "featured" in meta_override:
            content_entry_patch["featured"] = bool(meta_override["featured"])
        if external_links:
            content_entry_patch["externalLinks"] = external_links
            if external_links_label:
                content_entry_patch["externalLinksLabel"] = external_links_label

        return article_doc, content_entry_patch


def run_swift_extractor(pdf_path: Path, render_dir: str, render_mode: str = "figures") -> dict[str, Any]:
    proc = subprocess.run(
        ["swift", "-", str(pdf_path), render_dir, render_mode],
        input=SWIFT_EXTRACTOR,
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(proc.stdout)


def merge_same_y_pdf_lines(lines: list[dict[str, Any]], y_tol: float = 4.0) -> list[dict[str, Any]]:
    """Group PDFKit fragments sharing a visual baseline and join them left-to-right."""
    if not lines:
        return []
    sorted_lines = sorted(lines, key=lambda l: (l["yTop"], l["x"]))
    groups: list[list[dict[str, Any]]] = []
    for l in sorted_lines:
        if l["text"].strip() == "\ufffc":
            continue
        if not groups:
            groups.append([l])
            continue
        ref = groups[-1][0]
        if abs(l["yTop"] - ref["yTop"]) <= y_tol:
            groups[-1].append(l)
        else:
            groups.append([l])

    merged: list[dict[str, Any]] = []
    for grp in groups:
        grp.sort(key=lambda l: l["x"])
        acc = ""
        for item in grp:
            part = item["text"].strip()
            if not part:
                continue
            if not acc:
                acc = part
            elif acc.endswith("_") or part.startswith("_") or part == "_":
                acc += part
            else:
                acc += " " + part
        if not acc:
            continue
        x0 = min(item["x"] for item in grp)
        y0 = min(item["yTop"] for item in grp)
        x1 = max(item["x"] + item["w"] for item in grp)
        h_max = max(item["h"] for item in grp)
        merged.append({
            "text": re.sub(r"\s{2,}", " ", acc).strip(),
            "x": x0,
            "yTop": y0,
            "w": x1 - x0,
            "h": h_max,
        })
    return merged


def normalize_dossier_text(text: str) -> str:
    """Apply crisp editorial typography without altering factual meaning."""
    text = clean_inline_artifacts(text)
    text = text.replace("–", "–").replace(" - ", " – ")
    text = re.sub(r"\bCO2\b", "CO₂", text)
    text = re.sub(r"\bmicrometres\b", "μm", text)
    # Wrap Python solver filenames in inline code backticks
    text = re.sub(r"(?<!`)([A-Za-z0-9_]+\.py)(?!`)", r"`\1`", text)
    # Normalize "1-4" to "1–4" in integer scaling note
    text = re.sub(r"\b1-4 arbitrary units\b", "1–4 arbitrary units", text)
    return text.strip()


BULLET_PREFIX_RE = re.compile(
    r"^(?:(?P<sym>[-•o▪])|(?P<num>\d+)\.|(?P<alpha>[a-z])\.|(?P<roman>i{1,3}|iv|v)\.)\s+(?P<body>.+)$"
)


def classify_bullet_line(line: dict[str, Any]) -> tuple[str | None, str, str]:
    """Return (kind, marker, body) where kind is 'bullet'|'ordered'|None."""
    txt = line["text"].strip()
    m = BULLET_PREFIX_RE.match(txt)
    if not m:
        return None, "", txt
    body = m.group("body").strip()
    if m.group("sym"):
        return "bullet", m.group("sym"), body
    if m.group("num"):
        return "ordered", m.group("num"), body
    if m.group("alpha"):
        return "ordered", m.group("alpha"), body
    if m.group("roman"):
        return "ordered", m.group("roman"), body
    return None, "", txt


def build_nested_list_from_items(flat_items: list[dict[str, Any]]) -> dict[str, Any]:
    """Convert flat list of {x, kind, text} items into a nested list block."""
    if not flat_items:
        return {"type": "list", "ordered": False, "items": []}

    root_ordered = flat_items[0]["kind"] == "ordered"
    root_items: list[dict[str, Any]] = []
    # Stack holds tuples of (x_threshold, target_list_array)
    stack: list[tuple[float, list[dict[str, Any]]]] = [(flat_items[0]["x"], root_items)]

    for item in flat_items:
        ix = item["x"]
        node = {"text": normalize_dossier_text(item["text"]), "children": []}

        # Pop back to matching or shallower indent level
        while len(stack) > 1 and ix < stack[-1][0] - 8.0:
            stack.pop()

        top_x, top_list = stack[-1]
        if ix > top_x + 8.0 and top_list:
            parent = top_list[-1]
            parent["children"].append(node)
            stack.append((ix, parent["children"]))
        else:
            top_list.append(node)

    def prune_empty_children(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        cleaned: list[dict[str, Any]] = []
        for it in items:
            out: dict[str, Any] = {"text": it["text"]}
            if it["children"]:
                out["children"] = prune_empty_children(it["children"])
            cleaned.append(out)
        return cleaned

    return {
        "type": "list",
        "ordered": root_ordered,
        "items": prune_empty_children(root_items),
    }


def parse_notes_pdf(raw_doc: dict[str, Any]) -> dict[str, Any]:
    """Parse concise/bullet-style technical synthesis PDF into structured sections & outlines."""
    pages = raw_doc["pages"]
    all_lines: list[dict[str, Any]] = []
    for p in pages:
        merged = merge_same_y_pdf_lines(p["lines"])
        for l in merged:
            l["_page"] = p["pageNumber"]
            all_lines.append(l)

    # Identify first major section heading on Page 1
    first_sec_idx = 0
    for idx, l in enumerate(all_lines):
        if l["_page"] == 1 and l["x"] <= 75.0 and l["h"] >= 15.5 and l["yTop"] > 220.0:
            first_sec_idx = idx
            break

    front_lines = all_lines[:first_sec_idx]
    body_lines = all_lines[first_sec_idx:]

    front_meta = {
        "documentTitle": "",
        "event": "",
        "team": "",
        "clientPartner": "",
        "useCase": "",
    }
    use_case_parts: list[str] = []
    in_use_case = False
    for fl in front_lines:
        t = fl["text"].strip()
        if not t:
            continue
        if t.lower().startswith("client partner:"):
            in_use_case = False
            front_meta["clientPartner"] = t.split(":", 1)[1].strip()
        elif t.lower().startswith("use case:"):
            in_use_case = True
            use_case_parts.append(t.split(":", 1)[1].strip())
        elif in_use_case:
            use_case_parts.append(t)
        elif re.search(r"team\s*\d+", t, re.I):
            front_meta["team"] = t.strip("()")
        elif re.search(r"hackathon", t, re.I):
            front_meta["event"] = t
        elif not front_meta["documentTitle"]:
            front_meta["documentTitle"] = t
    front_meta["useCase"] = " ".join(use_case_parts).strip()

    # Segment body_lines into major sections
    raw_sections: list[dict[str, Any]] = []
    cur_sec: dict[str, Any] | None = None
    for l in body_lines:
        txt = l["text"].strip()
        kind, _, _ = classify_bullet_line(l)
        if l["x"] <= 75.0 and l["h"] >= 15.5 and kind is None:
            cur_sec = {"title": clean_inline_artifacts(txt), "lines": []}
            raw_sections.append(cur_sec)
        elif cur_sec is not None:
            cur_sec["lines"].append(l)

    # Convert each section's lines into structured blocks (subheading / list / table)
    parsed_sections: list[dict[str, Any]] = []
    for sec in raw_sections:
        title = sec["title"]
        slines = sec["lines"]
        blocks: list[dict[str, Any]] = []

        if "benchmarked results" in title.lower():
            # Parse ranked benchmark lines into a clean table
            rows: list[list[str]] = []
            platform_map = {
                "qubo": "Classical QUBO (Simulated)",
                "ibm-mis": "IBM Heron · Maximum Independent Set",
                "knapsack": "Classical Knapsack Baseline",
                "pasqal-mis": "Pasqal Fresnel · Native Rydberg MIS",
                "ibm-qubo": "IBM Heron · QUBO Encoding",
                "ibm-qaoa": "IBM Heron · QAOA Ansatz",
                "greedy": "Classical Greedy-Prune Baseline",
                "unoptimized always-on": "Unoptimised Always-On Baseline",
            }
            for l in slines:
                m = re.match(r"^(\d+)\.\s+(.+?)\s*:\s*([+\-]?\d[\d,]*)$", l["text"].strip())
                if m:
                    rank, solver, score = m.group(1), m.group(2).strip(), m.group(3).strip()
                    approach = platform_map.get(solver.lower(), "Benchmark Solver")
                    rows.append([rank, solver, score, approach])
            if rows:
                blocks.append({
                    "type": "table",
                    "headers": ["Rank", "Solver", "Net Reward", "Platform / Approach"],
                    "rows": rows,
                })
            parsed_sections.append({"title": title, "blocks": blocks})
            continue

        # Merge wrapped continuation lines onto the preceding bullet/item
        flat_tokens: list[dict[str, Any]] = []
        is_pipeline_sec = "architecture & solution pipeline" in title.lower()

        for l in slines:
            txt = l["text"].strip()
            kind, marker, body = classify_bullet_line(l)

            # Pipeline top-level stages ("1. Realistic Multi-Agent...") act as subheadings
            if is_pipeline_sec and kind == "ordered" and marker.isdigit() and l["x"] <= 95.0:
                flat_tokens.append({"role": "subheading", "text": f"{marker}. {body}", "x": l["x"]})
                continue

            # Unbulleted subheadings at left margin (x <= 75.0, e.g. Initial approach, Revised direction,
            # Pasqal Neutral Atoms, IBM Superconducting QPU, Solve Once, Re-Score Live Architecture)
            if kind is None and l["x"] <= 75.0:
                flat_tokens.append({"role": "subheading", "text": txt, "x": l["x"]})
                continue

            if kind is not None:
                flat_tokens.append({"role": "item", "kind": kind, "x": l["x"], "text": body})
            else:
                # Continuation line of previous item or subheading
                if flat_tokens and flat_tokens[-1]["role"] == "item":
                    prev_text = flat_tokens[-1]["text"]
                    if prev_text.endswith("-") and not prev_text.endswith(" -"):
                        flat_tokens[-1]["text"] = prev_text[:-1] + txt
                    else:
                        flat_tokens[-1]["text"] = prev_text + " " + txt
                elif flat_tokens and flat_tokens[-1]["role"] == "subheading":
                    flat_tokens[-1]["text"] = flat_tokens[-1]["text"] + " " + txt

        # Group consecutive items into list blocks separated by subheadings
        item_buf: list[dict[str, Any]] = []

        def flush_items() -> None:
            nonlocal item_buf
            if item_buf:
                blocks.append(build_nested_list_from_items(item_buf))
                item_buf = []

        for tok in flat_tokens:
            if tok["role"] == "subheading":
                flush_items()
                blocks.append({"type": "subheading", "text": normalize_dossier_text(tok["text"])})
            else:
                # Start a new list if switching between top-level bullet and top-level ordered list at base indent
                if item_buf and abs(tok["x"] - item_buf[0]["x"]) < 8.0 and tok["kind"] != item_buf[0]["kind"]:
                    flush_items()
                item_buf.append(tok)
        flush_items()

        parsed_sections.append({"title": title, "blocks": blocks})

    return {"frontMeta": front_meta, "sections": parsed_sections}


def extract_occluded_filtered_lines(page: dict[str, Any]) -> list[str]:
    """Filter out template placeholder text hidden underneath full-slide embedded images."""
    lines = page["lines"]
    large_images = [
        l for l in lines
        if l["text"].strip() == "\ufffc" and l["w"] > 400 and l["h"] > 250
    ]
    visible: list[str] = []
    for l in lines:
        t = l["text"].strip()
        if not t or t == "\ufffc":
            continue
        cx = l["x"] + l["w"] * 0.5
        cy = l["yTop"] + l["h"] * 0.5
        occluded = any(
            (img["x"] <= cx <= img["x"] + img["w"]) and (img["yTop"] <= cy <= img["yTop"] + img["h"])
            for img in large_images
        )
        if not occluded:
            visible.append(t)
    return visible


def extract_team_and_mentors_from_slides(pages: list[dict[str, Any]]) -> dict[str, Any]:
    """Extract Team members and Mentors dynamically from the closing Q&A / Team slide."""
    team: list[str] = []
    mentors: list[str] = []
    for p in reversed(pages):
        texts = [l["text"].strip() for l in sorted(p["lines"], key=lambda item: (item["yTop"], item["x"]))]
        if any(t.lower().startswith("team:") for t in texts):
            mode = ""
            for t in texts:
                if not t or t == "\ufffc":
                    continue
                if t.lower().startswith("team:"):
                    mode = "team"
                    continue
                if t.lower().startswith("mentors:"):
                    mode = "mentors"
                    continue
                if t in ("Q&A", "#UKQHack26") or "WITH THANKS" in t.upper():
                    continue
                if mode == "team":
                    team.append(t)
                elif mode == "mentors":
                    mentors.append(t)
            break
    return {"team": team, "mentors": mentors}


CURATED_SLIDE_SPECS: dict[str, list[dict[str, Any]]] = {
    "ukqhack26": [
        {
            "page": 4,
            "filename": "slide-04-problem.png",
            "crop": (40.0, 80.0, 920.0, 405.0),
            "sectionKey": "problem",
            "label": "Slide 04 · Problem Framing",
            "caption": "Operational objective presented to the NQCC judging panel: identifying idle cellular transceivers to sleep safely without degrading user quality of service.",
            "takeaways": [
                "ICT and radio access networks account for roughly 3% of the global energy footprint (Slide 3).",
                "Sleeping idle transceivers for just 1 hour yields ~4% energy savings, translating to £100M+ industry-wide cost and CO₂ reduction potential.",
            ],
        },
        {
            "page": 8,
            "filename": "slide-08-urban-grid-sim.png",
            "crop": (155.0, 0.0, 820.0, 498.0),
            "sectionKey": "physics",
            "label": "Slide 08 · Synthetic Urban Grid Simulation",
            "caption": "Discrete-event Mesa simulation baseline (t = 0, 16/16 sector cones powered) showing directional antenna footprints and pedestrian agent trajectories across synthetic city blocks.",
            "takeaways": [
                "Models continuous 2D agent motion across bounded urban blocks with directional multi-band sector cones.",
                "Tracks instantaneous cone utilisation and capacity saturation per simulation tick.",
            ],
        },
        {
            "page": 9,
            "filename": "slide-09-kensington-gis.png",
            "crop": (125.0, 12.0, 835.0, 498.0),
            "sectionKey": "physics",
            "label": "Slide 09 · Kensington GIS Multi-Agent Simulation",
            "caption": "Spatial Kensington GIS topology (t = 11, 15/16 sector cones active) integrating real road networks, land-use parcels, building footprints, and point-in-sector ray casting.",
            "takeaways": [
                "Maps real Kensington road/building GIS layers onto probabilistic diurnal routines across demographic archetypes.",
                "Demonstrates selective cone deactivation (15/16 powered) while maintaining full pedestrian coverage.",
            ],
        },
        {
            "page": 7,
            "filename": "slide-07-formulation-grid.png",
            "crop": (15.0, 105.0, 945.0, 455.0),
            "sectionKey": "classical",
            "label": "Slide 07 · Spatial Demand Grid & MILP Baseline",
            "caption": "Three-panel formulation view: 2×2 MILP optimal R/G band activation (minimum energy = 4), 10×8 discrete spatial demand grid (R = +1, G = +2), and directional sector reachability cones.",
            "takeaways": [
                "Translates continuous geospatial mobility snapshots into an integer-demand bipartite reachability graph (demand scaled 1–4).",
                "Establishes exact per-step and full-horizon MILP ground-truth baselines for dual-band R/G transceiver states.",
            ],
        },
        {
            "page": 11,
            "filename": "slide-11-quantum-hardware.png",
            "crop": (18.0, 74.0, 948.0, 534.0),
            "sectionKey": "quantum",
            "label": "Slide 11 · Dual QPU Hardware Targets",
            "caption": "Physical quantum processors evaluated during the hackathon: Pasqal's room-temperature 100-qubit neutral-atom Fresnel QPU (<10 kW, optical tweezers & SLM/AOD register) alongside IBM Quantum Heron (156-qubit tunable-coupler processor).",
            "takeaways": [
                "Pasqal neutral atoms naturally encode conflict graphs via the physical Rydberg blockade radius in 2D tweezer arrays.",
                "IBM Quantum Heron executes penalty-encoded QUBO, QAOA, and MIS Ising formulations on 156 tunable-coupler qubits.",
            ],
        },
        {
            "page": 14,
            "filename": "slide-14-solver-rewards.png",
            "crop": (20.0, 72.0, 940.0, 490.0),
            "sectionKey": "results",
            "label": "Slide 14 · 19-Solver Reward Benchmark",
            "caption": "Comprehensive 19-solver evaluation ranked by net operational reward (reward = served − 2 × energy − 8 × unserved), spanning classical QUBO (+34,066), IBM-MIS (+20,905), Pasqal-MIS (+19,445), and unoptimised always-on (−72,079).",
            "takeaways": [
                "All top quantum and hybrid formulations (IBM-MIS +20,905, Pasqal-MIS +19,445, IBM-QUBO +16,766) outperform greedy (+6,988), genetic (−7,081), and always-on (−72,079) baselines.",
                "Live classical re-scoring and single-flip downhill polish over cached QPU bitstrings achieves millisecond runtime latency.",
            ],
        },
        {
            "page": 15,
            "filename": "slide-15-equity-analysis.png",
            "crop": (10.0, 72.0, 910.0, 492.0),
            "sectionKey": "results",
            "label": "Slide 15 · STATES Demographic Equity Audit",
            "caption": "Responsible-quantum fairness audit asking 'Does saving energy cause the inequity?', comparing demand-loss spread across affluent, middle, and deprived neighbourhoods for every solver.",
            "takeaways": [
                "Audits every solver against NQCC STATES principles (Societally Beneficial, Transparent, Equitable, Safe) rather than optimising energy alone.",
                "Reveals that naive energy-saving policies disproportionately degrade deprived areas (up to 18.8% spread), while IBM-MIS narrows spread to 10.6% and highlights the need for fairness-constrained SLAs.",
            ],
        },
    ]
}


def parse_presentation_pdf(
    raw_doc: dict[str, Any],
    slug: str,
    assets_out_dir: Path,
    meta_override: dict[str, Any],
) -> dict[str, Any]:
    """Extract team credits and crop clean high-DPI slide figures into assets/works/<slug>/."""
    assets_out_dir.mkdir(parents=True, exist_ok=True)
    for old_file in list(assets_out_dir.glob("slide-*.png")) + list(assets_out_dir.glob("fig-*.png")):
        old_file.unlink()

    pages = raw_doc["pages"]
    pages_by_num = {p["pageNumber"]: p for p in pages}
    credits_info = extract_team_and_mentors_from_slides(pages)

    slide_specs = meta_override.get("slides") or CURATED_SLIDE_SPECS.get(slug, [])
    figures_by_section: dict[str, list[dict[str, Any]]] = {}
    all_figures: list[dict[str, Any]] = []

    if slide_specs:
        for spec in slide_specs:
            pnum = int(spec["page"])
            page = pages_by_num.get(pnum)
            if not page:
                continue
            render_path = page.get("renderedImagePath")
            if not render_path or not Path(render_path).exists():
                continue
            page_img = Image.open(render_path)
            x0, y0, x1, y1 = spec["crop"]
            out_name = spec["filename"]
            out_path = assets_out_dir / out_name
            crop_w, crop_h = crop_and_trim_figure(
                page_img, x0, y0, x1, y1, page["width"], page["height"], out_path
            )
            fig_block = {
                "type": "figure",
                "kind": "slide",
                "id": Path(out_name).stem,
                "label": spec["label"],
                "caption": spec["caption"],
                "takeaways": spec.get("takeaways", []),
                "src": f"./assets/works/{slug}/{out_name}",
                "width": crop_w,
                "height": crop_h,
                "page": pnum,
            }
            all_figures.append(fig_block)
            sec_key = spec.get("sectionKey", "slides")
            figures_by_section.setdefault(sec_key, []).append(fig_block)
    else:
        # Generic fallback for arbitrary future presentation decks: crop non-title/non-closing slides
        for p in pages:
            pnum = p["pageNumber"]
            if pnum in (1, len(pages)):
                continue
            render_path = p.get("renderedImagePath")
            if not render_path or not Path(render_path).exists():
                continue
            vis_lines = extract_occluded_filtered_lines(p)
            page_img = Image.open(render_path)
            out_name = f"slide-{pnum:02d}.png"
            out_path = assets_out_dir / out_name
            crop_w, crop_h = crop_and_trim_figure(
                page_img, 18.0, 68.0, p["width"] - 18.0, p["height"] - 48.0, p["width"], p["height"], out_path
            )
            title_guess = vis_lines[0] if vis_lines else f"Slide {pnum}"
            fig_block = {
                "type": "figure",
                "kind": "slide",
                "id": f"slide-{pnum:02d}",
                "label": f"Slide {pnum:02d} · {title_guess}",
                "caption": " ".join(vis_lines[1:4]) if len(vis_lines) > 1 else title_guess,
                "takeaways": [],
                "src": f"./assets/works/{slug}/{out_name}",
                "width": crop_w,
                "height": crop_h,
                "page": pnum,
            }
            all_figures.append(fig_block)
            figures_by_section.setdefault("slides", []).append(fig_block)

    return {
        "creditsInfo": credits_info,
        "figuresBySection": figures_by_section,
        "allFigures": all_figures,
    }


def classify_work_pdfs(pdfs: list[Path], meta_override: dict[str, Any]) -> tuple[list[Path], list[Path]]:
    """Separate PDFs inside works/<slug>/ into (notes_pdfs, presentation_pdfs)."""
    explicit_notes = meta_override.get("notesPdf")
    explicit_pres = meta_override.get("presentationPdf")

    notes: list[Path] = []
    presentations: list[Path] = []

    for pdf in pdfs:
        name_l = pdf.name.lower()
        if explicit_notes and pdf.name == explicit_notes:
            notes.append(pdf)
            continue
        if explicit_pres and pdf.name == explicit_pres:
            presentations.append(pdf)
            continue
        if any(k in name_l for k in ("presentation", "slides", "deck", "pitch")):
            presentations.append(pdf)
        elif any(k in name_l for k in ("synthesis", "notes", "technical", "brief", "report")):
            notes.append(pdf)
        else:
            # Inspect page 1 orientation as fallback
            with tempfile.TemporaryDirectory() as tmpdir:
                probe = run_swift_extractor(pdf, tmpdir, "figures")
            p1 = probe["pages"][0] if probe["pages"] else {"width": 595, "height": 842}
            if p1["width"] > p1["height"]:
                presentations.append(pdf)
            else:
                notes.append(pdf)

    return notes, presentations


def parse_dossier_work(
    slug: str,
    pdfs: list[Path],
    meta_override: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build a Competition & Architecture Dossier from technical notes + presentation slide deck."""
    notes_pdfs, pres_pdfs = classify_work_pdfs(pdfs, meta_override)
    assets_out_dir = ASSETS_WORKS_DIR / slug

    notes_parsed: dict[str, Any] = {"frontMeta": {}, "sections": []}
    if notes_pdfs:
        with tempfile.TemporaryDirectory() as tmpdir:
            raw_notes = run_swift_extractor(notes_pdfs[0], tmpdir, "figures")
        notes_parsed = parse_notes_pdf(raw_notes)

    pres_parsed: dict[str, Any] = {"creditsInfo": {"team": [], "mentors": []}, "figuresBySection": {}, "allFigures": []}
    if pres_pdfs:
        with tempfile.TemporaryDirectory() as tmpdir:
            raw_pres = run_swift_extractor(pres_pdfs[0], tmpdir, "slides")
            pres_parsed = parse_presentation_pdf(raw_pres, slug, assets_out_dir, meta_override)

    front_meta = notes_parsed["frontMeta"]
    credits_info = pres_parsed["creditsInfo"]
    figs_by_sec = pres_parsed["figuresBySection"]

    # Map extracted notes sections cleanly by keyword
    notes_sec_map: dict[str, list[dict[str, Any]]] = {}
    for s in notes_parsed["sections"]:
        tl = s["title"].lower()
        if "problem statement" in tl:
            notes_sec_map["problem"] = s["blocks"]
        elif "architecture & solution" in tl:
            notes_sec_map["pipeline"] = s["blocks"]
        elif "physics, radio" in tl:
            notes_sec_map["physics"] = s["blocks"]
        elif "classical optimisation" in tl:
            notes_sec_map["classical"] = s["blocks"]
        elif "quantum implementations" in tl:
            notes_sec_map["quantum"] = s["blocks"]
        elif "business, industrial" in tl:
            notes_sec_map["impact"] = s["blocks"]
        elif "benchmarked results" in tl:
            notes_sec_map["results"] = s["blocks"]
        else:
            notes_sec_map[slug_to_id(s["title"])] = s["blocks"]

    # Construct ordered dossier sections combining technical notes, KaTeX equations, and slide figures
    sections: list[dict[str, Any]] = []

    ukq_equations: dict[str, dict[str, Any]] = {}
    if slug == "ukqhack26":
        ukq_equations = {
            "1": {
                "type": "equation",
                "number": "1",
                "label": "Equation (1) — Operational Evaluation Objective",
                "latex": r"\mathrm{Reward} = \mathrm{Served\ Demand} - 2 \times \mathrm{Energy\ Consumed} - 8 \times \mathrm{Unserved\ Demand}",
                "caption": "Multi-metric evaluator penalising energy burn (2×) and SLA violations (8×), subject to 100% SLA requiring Unserved Demand = 0.",
            },
            "2": {
                "type": "equation",
                "number": "2",
                "label": "Equation (2) — 3×3 Grid MILP Objective & Demand Constraint",
                "latex": r"\min E(R, G) = \sum_{i=1}^{9} (R_i + 2G_i), \quad R_i, G_i \in \{0, 1\}, \quad S_c = \sum_{i \in N(c)} (R_i + 2G_i) \ge D_c",
                "caption": "Dual-band radio activation cost across base-station transceivers (standard $R = +1$, boost $G = +2$) constrained to satisfy local spatial demand $D_c$.",
            },
            "3": {
                "type": "equation",
                "number": "3",
                "label": "Equation (3) — QUBO Penalty Transformation",
                "latex": r"H_{\mathrm{QUBO}} = \sum_{i} (R_i + 2G_i) + \lambda \sum_{c} (S_c - D_c - s_c)^2 = C + \sum_{i} a_i x_i + \sum_{i < j} b_{ij} x_i x_j = x^T Q x + C",
                "caption": "Slack-variable QUBO encoding translating capacity constraints into quadratic Ising/QPU couplings (Slide 12).",
            },
            "4": {
                "type": "equation",
                "number": "4",
                "label": "Equation (4) — IBM Heron Ising Cost Hamiltonian",
                "latex": r"H_C = C' + \sum_{i} h_i Z_i + \sum_{i < j} J_{ij} Z_i Z_j",
                "caption": "Pauli-$Z$ spin mapping of local biases $h_i$ and logical transceiver couplings $J_{ij}$ executed on IBM Quantum Heron (Slide 13).",
            },
            "5": {
                "type": "equation",
                "number": "5",
                "label": "Equation (5) — Pasqal Neutral-Atom Rydberg Hamiltonian",
                "latex": r"H(t) = \frac{\hbar \Omega(t)}{2} \sum_{i} X_i - \hbar \delta(t) \sum_{i} n_i + \sum_{i < j} \frac{C_6}{R_{ij}^6} n_i n_j",
                "caption": "Analogue Rydberg evolution driven by Rabi frequency $\\Omega(t)$, detuning $\\delta(t)$, occupation $n_i = |r_i\\rangle\\langle r_i|$, and van der Waals blockade $C_6 / R_{ij}^6$ (Slide 13).",
            },
        }

    manuscript_path = WORKS_DIR / slug / "manuscript.json"
    manuscript_sections: dict[str, Any] = {}
    if manuscript_path.exists():
        manuscript_sections = json.loads(manuscript_path.read_text(encoding="utf-8")).get("sections", {})

    slot_registry: dict[str, list[dict[str, Any]]] = {}
    for eq_num, eq_blk in ukq_equations.items():
        slot_registry[f"eq:{eq_num}"] = [eq_blk]
    for fig_blk in pres_parsed["allFigures"]:
        slot_registry[f"fig:{fig_blk['id']}"] = [fig_blk]
    for sec_key, sec_blks in notes_sec_map.items():
        tables = [b for b in sec_blks if b.get("type") == "table"]
        if tables:
            slot_registry[f"notes_table:{sec_key}"] = tables

    def _ukq_norm(obj: Any) -> Any:
        if isinstance(obj, str):
            return (
                obj.replace("Unoptimized", "Unoptimised")
                .replace("unoptimized", "unoptimised")
                .replace("Modeling", "Modelling")
                .replace("modeling", "modelling")
            )
        if isinstance(obj, list):
            return [_ukq_norm(x) for x in obj]
        if isinstance(obj, dict):
            return {k: _ukq_norm(v) for k, v in obj.items()}
        return obj

    def resolve_section_blocks(section_key: str, default_blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        override = manuscript_sections.get(section_key)
        if isinstance(override, list) and override:
            resolved: list[dict[str, Any]] = []
            for blk in override:
                if isinstance(blk, dict) and blk.get("type") == "slot":
                    resolved.extend(slot_registry.get(blk.get("ref", ""), []))
                elif isinstance(blk, dict):
                    resolved.append(dict(blk))
            return _ukq_norm(resolved) if slug == "ukqhack26" else resolved
        return _ukq_norm(default_blocks) if slug == "ukqhack26" else default_blocks

    def add_section(sec_id: str, number: str, title: str, blocks: list[dict[str, Any]]) -> None:
        if blocks:
            sections.append({
                "id": sec_id,
                "number": number,
                "title": title,
                "level": 2,
                "blocks": blocks,
            })

    # 1. Problem Statement & Strategic Pivot
    s1_default = list(notes_sec_map.get("problem", []))
    s1_default.extend(figs_by_sec.get("problem", []))
    s1_blocks = resolve_section_blocks("problem", s1_default)
    add_section("sec-1-problem-statement", "1", "Problem Statement & Strategic Pivot", s1_blocks)

    # 2. Architecture & Solution Pipeline
    s2_default = list(notes_sec_map.get("pipeline", []))
    if slug == "ukqhack26" and s2_default:
        s2_default.append(ukq_equations["1"])
    s2_blocks = resolve_section_blocks("pipeline", s2_default)
    add_section("sec-2-architecture-pipeline", "2", "Architecture & Solution Pipeline", s2_blocks)

    # 3. Physics, Radio Propagation & Mobility Engine
    s3_default = list(notes_sec_map.get("physics", []))
    s3_default.extend(figs_by_sec.get("physics", []))
    s3_blocks = resolve_section_blocks("physics", s3_default)
    add_section("sec-3-physics-mobility", "3", "Physics, Radio Propagation & Mobility Engine", s3_blocks)

    # 4. Classical Optimisation & QUBO Formulation
    s4_default = list(notes_sec_map.get("classical", []))
    if slug == "ukqhack26" and s4_default:
        s4_default.append(ukq_equations["2"])
        s4_default.append(ukq_equations["3"])
    s4_default.extend(figs_by_sec.get("classical", []))
    s4_blocks = resolve_section_blocks("classical", s4_default)
    add_section("sec-4-classical-qubo", "4", "Classical Optimisation & QUBO Formulation", s4_blocks)

    # 5. Quantum Implementations & Live-Scoring Architecture
    s5_default = list(notes_sec_map.get("quantum", []))
    if slug == "ukqhack26" and s5_default:
        s5_default.append(ukq_equations["4"])
        s5_default.append(ukq_equations["5"])
    s5_default.extend(figs_by_sec.get("quantum", []))
    s5_blocks = resolve_section_blocks("quantum", s5_default)
    add_section("sec-5-quantum-implementations", "5", "Quantum Implementations & Live-Scoring Architecture", s5_blocks)

    # 6. Benchmarked Results & Responsible Equity Audit
    s6_default = list(notes_sec_map.get("results", []))
    s6_default.extend(figs_by_sec.get("results", []))
    s6_blocks = resolve_section_blocks("results", s6_default)
    add_section("sec-6-results-equity", "6", "Benchmarked Results & Responsible Equity Audit", s6_blocks)

    # 7. Business, Industrial & Societal Impact
    s7_default = list(notes_sec_map.get("impact", []))
    if slug == "ukqhack26" and s7_default:
        s7_default.append({
            "type": "subheading",
            "text": "Scalability & Responsible Quantum Principles (STATES)",
        })
        s7_default.append({
            "type": "list",
            "ordered": False,
            "items": [
                {"text": "Exact combinatorial search scales exponentially as $O(2^N)$ with transceiver count, motivating QPU-assisted candidate pool generation paired with millisecond classical local descent."},
                {"text": "Guided by NQCC STATES principles: Societally Beneficial; Trusted, Transparent & Explainable; Equitable, Fair & Inclusive; and Safe, Reliable & Accountable (Slide 5)."},
            ],
        })
    s7_blocks = resolve_section_blocks("impact", s7_default)
    add_section("sec-7-impact-feasibility", "7", "Business, Industrial & Societal Impact", s7_blocks)

    # Fallback: append any remaining unplaced notes sections or slide figures
    placed_fig_ids = {blk["id"] for s in sections for blk in s["blocks"] if blk.get("type") == "figure"}
    unplaced_figs = [f for f in pres_parsed["allFigures"] if f["id"] not in placed_fig_ids]
    if unplaced_figs:
        add_section(f"sec-{len(sections) + 1}-slide-deck", str(len(sections) + 1), "Presentation Deck Figures", unplaced_figs)

    # Acknowledgements / Credits
    acknowledgements: list[str] = []
    team_list = credits_info.get("team", [])
    mentors_list = credits_info.get("mentors", [])
    if team_list or mentors_list:
        if team_list:
            acknowledgements.append(f"Team 9: {', '.join(team_list)}.")
        if mentors_list:
            acknowledgements.append(f"Mentors & Hardware Support: {'; '.join(mentors_list)}.")
        acknowledgements.append("Awarded 1st Place at the 2026 UK Quantum Hackathon hosted by the National Quantum Computing Centre (NQCC), with Tech Mahindra as end-user client partner and Pasqal on Azure Quantum as hardware provider.")

    # Default / UKQHack26 metadata with meta.json override support
    is_ukq = slug == "ukqhack26"
    default_title = (
        "Dynamic Network Topology Optimisation for Low-Carbon Radio Access Networks"
        if is_ukq else (front_meta.get("useCase") or slug.replace("_", " ").title())
    )
    default_abstract = (
        "Awarded 1st Place at the 2026 UK NQCC Quantum Hackathon (Team 9, Tech Mahindra use case). "
        "Rather than predicting future mobile traffic alone, the team pivoted to dynamic Radio Access Network (RAN) "
        "topology optimisation—deciding which physical multi-band transceivers to put to sleep without violating user Service-Level Agreements. "
        "Built on a Mesa multi-agent Kensington GIS physics engine, the pipeline maps discrete spatial demand snapshots onto both "
        "Pasqal's Fresnel neutral-atom QPU (via force-directed Rydberg blockade Maximum Independent Set embedding) and IBM Quantum Heron "
        "(via QUBO/Ising QAOA and MIS encodings). Using a 'Solve Once, Re-Score Live' architecture that pairs offline QPU candidate generation "
        "with millisecond classical single-flip polish, small-scale simulations achieved ~40% electricity reduction and were audited against "
        "NQCC STATES demographic equity metrics."
        if is_ukq else (front_meta.get("useCase") or "")
    )

    title = meta_override.get("title", default_title)
    short_title_str = (
        "Quantum RAN Topology Optimisation"
        if is_ukq else meta_override.get("shortTitle", title)
    )
    year = normalize_year_only(meta_override.get("year") or "2026", "2026")
    date_str = normalize_year_only(meta_override.get("date") or year, year)
    venue = (
        "UK NQCC Quantum Hackathon 2026 — Tech Mahindra & Azure Pasqal"
        if is_ukq else meta_override.get("venue", front_meta.get("event") or "Technical Dossier")
    )
    authors = meta_override.get("authors", ["Aaditya Deshmukh & Team 9"] if is_ukq else ["Aaditya Deshmukh"])
    credits_line = (
        f"Team 9: {', '.join(team_list)} | Mentor: Tushar Srivastava (Tech Mahindra) | Hardware: Azure Pasqal"
        if (is_ukq and team_list)
        else meta_override.get(
            "credits",
            (
                f"Team 9: {', '.join(team_list)} | Mentor: Tushar Srivastava (Tech Mahindra) | Hardware: Azure Pasqal"
                if team_list else ""
            ),
        )
    )
    abstract_text = meta_override.get("abstract", default_abstract)
    summary_snippet = meta_override.get(
        "summary",
        "1st-Place winning solution at the 2026 UK Quantum Hackathon: neutral-atom Rydberg blockade and IBM Heron optimisation for low-carbon Radio Access Networks, achieving ~40% simulated energy reduction."
        if is_ukq else (abstract_text.split(". ")[0] + "." if ". " in abstract_text else abstract_text[:220]),
    )
    award_str = "1st Place Winner (Team 9)" if is_ukq else meta_override.get("award", "")
    status_str = "" if is_ukq else meta_override.get("status", "")
    sublabel_str = "1st Place" if is_ukq else meta_override.get("sublabel", "Technical Dossier")
    category_str = meta_override.get("category", "Quantum Optimisation" if is_ukq else "Technical Systems")
    placard_label_str = (
        "Quantum Optimisation — 1st Place"
        if is_ukq else meta_override.get("placardLabel", "")
    )
    tags = (
        ["Quantum Optimisation", "Neutral Atoms (Pasqal)", "Rydberg MIS", "IBM Heron"]
        if is_ukq else meta_override.get("tags", ["Technical Dossier"])
    )
    metrics = meta_override.get(
        "metrics",
        [
            {"label": "Result", "value": "1st Place", "detail": "2026 UK Quantum Hackathon (Team 9)"},
            {"label": "Energy Impact", "value": "~40% Reduction", "detail": "Simulated RAN electricity burn"},
            {"label": "QPU Targets", "value": "Pasqal + IBM", "detail": "Fresnel Rydberg & 156q Heron"},
            {"label": "Client Partner", "value": "Tech Mahindra", "detail": "Low-Carbon RAN Topology"},
        ]
        if is_ukq else [],
    )

    # Compute reading time across all dossier text blocks
    def count_list_words(items: list[dict[str, Any]]) -> int:
        c = 0
        for it in items:
            c += len(it.get("text", "").split())
            if it.get("children"):
                c += count_list_words(it["children"])
        return c

    total_words = len(abstract_text.split())
    for sec in sections:
        for blk in sec["blocks"]:
            btype = blk.get("type")
            if btype in ("paragraph", "subheading"):
                total_words += len(blk.get("text", "").split())
            elif btype == "list":
                total_words += count_list_words(blk.get("items", []))
            elif btype == "figure":
                total_words += len(blk.get("caption", "").split())
                for tw in blk.get("takeaways", []):
                    total_words += len(tw.split())
            elif btype == "table":
                for row in blk.get("rows", []):
                    total_words += sum(len(str(cell).split()) for cell in row)
    reading_mins = max(1, round(total_words / 210))

    toc: list[dict[str, Any]] = [{"id": "section-abstract", "number": "", "title": "Dossier Summary", "level": 2}]
    for sec in sections:
        toc.append({
            "id": sec["id"],
            "number": sec["number"],
            "title": sec["title"],
            "level": sec["level"],
        })
    if acknowledgements:
        toc.append({"id": "section-acknowledgements", "number": "", "title": "Acknowledgements", "level": 2})

    external_links = _normalize_external_links(meta_override.get("externalLinks"))
    external_links_label = str(meta_override.get("externalLinksLabel") or "").strip()

    article_doc = {
        "slug": slug,
        "format": "dossier",
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "date": date_str,
        "year": year,
        "venue": venue,
        "credits": credits_line,
        "award": award_str,
        "status": status_str,
        "category": category_str,
        "sublabel": sublabel_str,
        "abstractLabel": "Dossier summary",
        "readingTime": f"{reading_mins} min read",
        "wordCount": total_words,
        "tags": tags,
        "metrics": metrics,
        "abstract": abstract_text,
        "toc": toc,
        "sections": sections,
        "acknowledgements": acknowledgements,
        "references": [],
        "figures": pres_parsed["allFigures"],
    }
    if placard_label_str:
        article_doc["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        article_doc["featured"] = bool(meta_override["featured"])
    if external_links:
        article_doc["externalLinks"] = external_links
        if external_links_label:
            article_doc["externalLinksLabel"] = external_links_label

    content_entry_patch = {
        "slug": slug,
        "format": "dossier",
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "category": category_str,
        "sublabel": sublabel_str,
        "status": status_str,
        "award": award_str,
        "credits": credits_line,
        "abstractLabel": "Dossier summary",
        "date": date_str,
        "year": year,
        "venue": venue,
        "readingTime": f"{reading_mins} min read",
        "tags": tags,
        "abstract": abstract_text,
        "summary": summary_snippet,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": "",
    }
    if placard_label_str:
        content_entry_patch["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        content_entry_patch["featured"] = bool(meta_override["featured"])
    if external_links:
        content_entry_patch["externalLinks"] = external_links
        if external_links_label:
            content_entry_patch["externalLinksLabel"] = external_links_label

    return article_doc, content_entry_patch


QE_MAJOR_HEADING_RE = re.compile(r"^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI)\.\s+(.+)$")
QE_SUB_HEADING_RE = re.compile(r"^([IVX]+\.[IVX]+)\s+(.+)$")
QE_ROMAN_REF_RE = re.compile(r"^(xiii|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)\.\s*(.+)$", re.I)

ROMAN_TO_INT = {
    "i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7,
    "viii": 8, "ix": 9, "x": 10, "xi": 11, "xii": 12, "xiii": 13,
}


def clean_qe_inline_math(text: str) -> str:
    """Clean Cambria-Math and PDFKit inline symbol artifacts into crisp KaTeX $...$ expressions."""
    urls: list[str] = []

    def mask_url(m: re.Match[str]) -> str:
        urls.append(m.group(0))
        return f"__URL_{len(urls) - 1}__"

    text = re.sub(r"https?://\S+", mask_url, text)

    # Fix multi-token Cambria-Math corrupted runs first (longest/most specific to shortest)
    exact_replacements = [
        ("𝑔(\")(0) = 0.009 ± 0.003 < 1", r"$g^{(2)}(0) = 0.009 \pm 0.003 < 1$"),
        ("𝑔(\")(0) = 2", r"$g^{(2)}(0) = 2$"),
        ("𝑔(\")(0) ≈ 0", r"$g^{(2)}(0) \approx 0$"),
        ("𝑔(\")(0)", r"$g^{(2)}(0)$"),
        ("|𝑆| = 2.15 ± 0.04 > 2", r"$|S| = 2.15 \pm 0.04 > 2$"),
        ("|𝑆| = 2.15 ± 0.04", r"$|S| = 2.15 \pm 0.04$"),
        ("|𝑆| = 2√2", r"$|S| = 2\sqrt{2}$"),
        ("2√2", r"$2\sqrt{2}$"),
        ("|𝑆|", r"$|S|$"),
        ("𝐸& = ℏ𝜔&", r"$E_i = \hbar\omega_i$"),
        ("𝜔&", r"$\omega_i$"),
        ("𝑝 ⃗ & = ℏ𝑘 6⃗ &", r"$\vec{p}_i = \hbar\vec{k}_i$"),
        ("𝑝 & = ℏ𝑘 &", r"$\vec{p}_i = \hbar\vec{k}_i$"),
        ("𝑝 & = ℏ𝑘", r"$\vec{p}_i = \hbar\vec{k}_i$"),
        ("for wavevectors 𝑘'", r"for wavevectors $\vec{k}_i$"),
        ("for wavevectors $k$'", r"for wavevectors $\vec{k}_i$"),
        ("𝑘'", r"$\vec{k}_i$"),
        ("𝑛&", r"$n_i$"),
        ("𝑖()", r"$i^{\mathrm{th}}$"),
        ("𝑗()", r"$j^{\mathrm{th}}$"),
        ("𝑅&*", r"$R_{ij}$"),
        ("𝑅*", r"$R_j$"),
        ("110 𝑛𝑠", r"$110\ \mathrm{ns}$"),
        ("0.5 𝑘𝐻𝑧", r"$0.5\ \mathrm{kHz}$"),
        ("10 ± 1 𝑛𝑠", r"$10 \pm 1\ \mathrm{ns}$"),
        ("10 ± 𝑛𝑠", r"$10 \pm 1\ \mathrm{ns}$"),
        ("∆𝑡 = 0", r"$\Delta t = 0$"),
        ("∆𝑡", r"$\Delta t$"),
        ("𝜇 = 𝑟 ∙ ∆𝑡", r"$\mu = r \cdot \Delta t$"),
        ("𝑟 = 1.5 ± 0.2 𝑘𝐻𝑧", r"$r = 1.5 \pm 0.2\ \mathrm{kHz}$"),
        ("𝑟% = 𝑟\" = 1.5 ± 0.2 𝑘𝐻𝑧", r"$r_1 = r_2 = 1.5 \pm 0.2\ \mathrm{kHz}$"),
        ("𝑁/(0)1231(&456) = 2.3 × 10-\" ± 0.8 × 10-\"", r"$N_{C(\mathrm{Theoretical})} = 2.3 \times 10^{-2} \pm 0.8 \times 10^{-2}$"),
        ("𝑁/(78$13&91+(56) = 1 × 10-% ± 1 × 10-%", r"$N_{C(\mathrm{Experimental})} = 1 \times 10^{-1} \pm 1 \times 10^{-1}$"),
        ("𝑟% = 70 ± 5 𝑘𝐻𝑧, and 𝑟\" = 89 ± 10 𝑘𝐻𝑧", r"$r_1 = 70 \pm 5\ \mathrm{kHz}$, and $r_2 = 89 \pm 10\ \mathrm{kHz}$"),
        ("10 𝑛𝑠", r"$10\ \mathrm{ns}$"),
        ("𝑁/ = 𝐴∆𝑡 + 𝐵", r"$N_C = A\Delta t + B$"),
        ("𝑁/", r"$N_C$"),
        ("(𝐻𝑧)", r"$(\mathrm{Hz})$"),
        ("35 ± 7 𝐻𝑧", r"$35 \pm 7\ \mathrm{Hz}$"),
        ("𝐼 ∝ power 𝑃", r"$I \propto \text{power } P$"),
        ("〈𝑁</〉 ∝ 𝑃& \"", r"$\langle N_{AC} \rangle \propto P_i^2$"),
        ("〈𝑁</〉 ∝ 𝑃&", r"$\langle N_{AC} \rangle \propto P_i^2$"),
        ("∑ 𝑃& = 1 &>% ,", r"$\sum_{i=1}^{N} P_i = 1$,"),
        ("∑ 𝑃& = 1", r"$\sum_{i=1}^{N} P_i = 1$"),
        ("𝑛&", r"$n_i$"),
        ("𝑟&", r"$r_i$"),
        ("𝑎A 𝑎𝑛𝑑 𝑎%", r"$a_0$ and $a_1$"),
        ("𝐸g𝑎&, 𝑏*i", r"$E(a_i, b_j)$"),
        ("5$ \" and 5$ \" + C D", r"$\frac{a_i}{2}$ and $\frac{a_i}{2} + \frac{\pi}{4}$"),
        ("5$ and 5$ +", r"$\frac{a_i}{2}$ and $\frac{a_i}{2} + \frac{\pi}{4}$"),
        ("5$ and 5$", r"$\frac{a_i}{2}$ and $\frac{a_i}{2} + \frac{\pi}{4}$"),
        ("𝑎&", r"$a_i$"),
        ("𝑒&G", r"$e^{i\varphi}$"),
        ("Δ𝑉 =", r"$\Delta V =$"),
        ("39 ± 2 𝑉", r"$39 \pm 2\ \mathrm{V}$"),
        ("−0.206 𝐻𝑧/𝑉", r"$-0.206\ \mathrm{Hz/V}$"),
        ("𝜆 = 633𝑛𝑚", r"$\lambda = 633\ \mathrm{nm}$"),
        ("633𝑛𝑚", r"$633\ \mathrm{nm}$"),
        ("~810𝑛𝑚", r"${\sim}810\ \mathrm{nm}$"),
        ("810𝑛𝑚", r"$810\ \mathrm{nm}$"),
        ("𝑐𝑜𝑖𝑛𝑐𝑖𝑑𝑒𝑛𝑐𝑒 = 𝐴 ∙ 𝑐𝑜𝑠(𝐵 ∗ 𝑉 + 𝐶) + 𝐷", r"$\mathrm{coincidence} = A \cdot \cos(B \cdot V + C) + D$"),
        ("𝜎= ∝ √𝑁", r"$\sigma_N \propto \sqrt{N}$"),
        ("𝑐 = 3 × 10Q 𝑚𝑠-%", r"$c = 3 \times 10^8\ \mathrm{m\,s}^{-1}$"),
        ("EQUATION (", "Equation ("),
        ("FIGURE ", "Figure "),
        ("REFERENCE [", "Reference ["),
        ("APPENDIX ", "Appendix "),
    ]
    for old, new in exact_replacements:
        text = text.replace(old, new)

    # Individual mathematical italic letters from Cambria Math (Unicode Mathematical Alphanumeric Symbols)
    single_math_map = [
        (r"𝐴𝐵\s+and\s+𝐶𝐷", r"$AB$ and $CD$"),
        (r"𝐴𝐷\s+and\s+𝐵𝐶", r"$AD$ and $BC$"),
        (r"detectors\s+𝐴\s+and\s+𝐵", r"detectors $A$ and $B$"),
        (r"where\s+𝐴,𝐷\s+are\s+linear\s+functions\s+of\s+𝑉,\s+and\s+𝐵,C\s+are", r"where $A, D$ are linear functions of $V$, and $B, C$ are"),
        (r"detector\s+𝑖,", r"detector $i$,"),
        (r"detector\s+𝑗,", r"detector $j$,"),
        (r"detector\s+𝑗\.", r"detector $j$."),
        (r"\bprobability\s+𝑝\b", r"probability $p$"),
        (r"\bfor\s+𝑏\.", r"for $b$."),
        (r"\befficiency\s+𝜂,\s+Planck’s\s+constant\s+ℎ,\s+and\s+frequency\s+of\s+photon\s+𝑓\.", r"efficiency $\eta$, Planck’s constant $h$, and photon frequency $f$."),
        (r"\bobserving\s+𝑛\s+photons\b", r"observing $n$ photons"),
        (r"\band\s+𝑟\s+is\s+the\s+count\s+rate\b", r"and $r$ is the count rate"),
        (r"\bfor\s+displacement\s+Δ𝐿,\s+and\s+piezoelectric\s+applied\s+voltage\s+𝑉\.", r"for displacement $\Delta L$, and piezoelectric applied voltage $V$."),
        (r"\bdisplacement\s+Δ𝐿\s+and\s+voltage\s+𝑉\.", r"displacement $\Delta L$ and voltage $V$."),
        (r"\bphase\s+difference\s+𝜑\b", r"phase difference $\varphi$"),
        (r"\bcounts\s+𝑁\.", r"counts $N$."),
    ]
    for pat, repl in single_math_map:
        text = re.sub(pat, lambda _m, r=repl: r, text)

    # Clean remaining stray Cambria italic letters outside $...$
    segments = re.split(r"(\$[^$]+\$)", text)
    math_unicode_map = {
        "𝐴": "A", "𝐵": "B", "𝐶": "C", "𝐷": "D", "𝐸": "E", "𝐹": "F",
        "𝐼": "I", "𝐿": "L", "𝑁": "N", "𝑃": "P", "𝑅": "R", "𝑆": "S",
        "𝑉": "V", "𝑎": "a", "𝑏": "b", "𝑐": "c", "𝑓": "f", "𝑔": "g",
        "ℎ": "h", "𝑖": "i", "𝑗": "j", "𝑘": "k", "𝑛": "n", "𝑝": "p",
        "𝑟": "r", "𝑡": "t", "𝜂": "\\eta", "𝜆": "\\lambda", "𝜇": "\\mu",
        "𝜎": "\\sigma", "𝜑": "\\varphi", "𝜔": "\\omega",
    }
    rebuilt: list[str] = []
    for seg in segments:
        if seg.startswith("$") and seg.endswith("$"):
            rebuilt.append(seg)
            continue
        for uch, rep in math_unicode_map.items():
            if uch in seg:
                seg = seg.replace(uch, f"${rep}$" if not rep.startswith("\\") else f"${rep}$")
        # Merge adjacent $...$ $...$ only if identical wrapper isn't needed; clean "$$" artifacts
        seg = seg.replace("$$", " ")
        rebuilt.append(seg)

    text = "".join(rebuilt)
    text = text.replace("$\\mu$ = $r$ ∙ $\\Delta t$", "$\\mu = r \\cdot \\Delta t$")
    text = text.replace("$N_C$ = $A$$\\Delta t$ + $B$", "$N_C = A\\Delta t + B$")
    text = text.replace("$|S| = 2\\sqrt{2}$ > 2", "$|S| = 2\\sqrt{2} > 2$")
    text = text.replace("$\\Delta V =$ $39 \\pm 2\\ \\mathrm{V}$", "$\\Delta V = 39 \\pm 2\\ \\mathrm{V}$")
    text = text.replace(
        "and hence the \". Hence assuming that dependence of $\\langle N_{AC} \\rangle \\propto P_i^2$ amplitude must vary",
        "and hence the dependence of $\\langle N_{AC} \\rangle \\propto P_i^2$. Hence assuming that amplitude must vary",
    )
    text = text.replace("∙", "$\\cdot$")
    text = clean_inline_artifacts(text)

    for idx, url in enumerate(urls):
        text = text.replace(f"__URL_{idx}__", url)

    return text


def qe_crop_figures(pages: list[dict[str, Any]], slug: str) -> dict[str, dict[str, Any]]:
    """Crop the 7 high-DPI figures for Beyond Classical Physics.pdf."""
    assets_out_dir = ASSETS_WORKS_DIR / slug
    assets_out_dir.mkdir(parents=True, exist_ok=True)
    for old_fig in assets_out_dir.glob("fig-*.png"):
        old_fig.unlink()

    pages_by_num = {p["pageNumber"]: p for p in pages}
    specs = [
        {
            "key": "1",
            "page": 2,
            "crop": (308.0, 275.0, 548.0, 585.0),
            "label": "Figure 1",
            "caption": "Artists’ impression of the type-II SPDC down-conversion cone, where generated photons have orthogonal polarisations [12]. Edited to match the $405\\ \\mathrm{nm}$ blue pump beam down-converted into $810\\ \\mathrm{nm}$ infrared photon pairs.",
        },
        {
            "key": "2A",
            "page": 3,
            "crop": (48.0, 50.0, 290.0, 192.0),
            "label": "Figure 2A",
            "caption": "Photograph of the apparatus with the following components: 1 – pump laser, 2 – aligning mirrors, 3 – laser interlock, 4 – waveplates, 5 – crystal, 6 – photon detectors, 7 – alignment laser, 8 – piezoelectric controller, 9 – coincidence counting electronics.",
        },
        {
            "key": "2B",
            "page": 3,
            "crop": (48.0, 192.5, 290.0, 365.0),
            "label": "Figure 2B",
            "caption": "Schematic representation of the beam path and optical components [1].",
        },
        {
            "key": "3",
            "page": 4,
            "crop": (48.0, 574.0, 290.0, 659.5),
            "label": "Figure 3",
            "caption": "Schematic of the electronics setup. Signals from the detectors are sent into digital counters and a coincidence module, with switches determining which one of Alice and Bob’s two detectors are chosen for coincidence counting [1].",
        },
        {
            "key": "4",
            "page": 5,
            "crop": (48.0, 122.0, 290.0, 307.5),
            "label": "Figure 4",
            "caption": "Coincidence count rate $N_C$ as a function of time window $\\Delta t$. The red line represents the best-fit linear relation obtained from experimental data, while the blue shaded region indicates the theoretical prediction bounds from Poisson statistics. The linear correlation coefficient of $0.9984$ confirms the expected linear dependence.",
        },
        {
            "key": "5",
            "page": 9,
            "crop": (48.0, 50.0, 290.0, 220.0),
            "label": "Figure 5",
            "caption": "Coincidence rate as a function of applied piezoelectric voltage, exhibiting single-photon interference. Error bars represent statistical uncertainties arising from Poisson fluctuations in photon detection. The data exhibits a decaying interference pattern due to phase drift and gradual optical misalignment.",
        },
        {
            "key": "6",
            "page": 9,
            "crop": (48.0, 291.5, 290.0, 465.5),
            "label": "Figure 6",
            "caption": "Corrected interference pattern after subtracting linear decay from raw data with sinusoidal fitting. This trend confirms the phase-dependent single-photon interference fringe pattern. Line of best fit is modelled using $\\mathrm{coincidence} = A \\cdot \\cos(B \\cdot V + C) + D$, where $A, D$ are linear functions of $V$, and $B, C$ are fixed constants.",
        },
    ]

    figures: dict[str, dict[str, Any]] = {}
    for sp in specs:
        page = pages_by_num.get(sp["page"])
        if not page:
            continue
        render_path = page.get("renderedImagePath")
        if not render_path or not Path(render_path).exists():
            continue
        page_img = Image.open(render_path)
        x0, y0, x1, y1 = sp["crop"]
        fig_norm = fig_id_to_slug(sp["key"])
        out_name = f"fig-{fig_norm}.png"
        out_path = assets_out_dir / out_name
        w, h = crop_and_trim_figure(page_img, x0, y0, x1, y1, page["width"], page["height"], out_path)
        figures[sp["key"]] = {
            "type": "figure",
            "id": f"fig-{fig_norm}",
            "number": sp["key"],
            "label": sp["label"],
            "caption": sp["caption"],
            "src": f"./assets/works/{slug}/{out_name}",
            "width": w,
            "height": h,
            "page": sp["page"],
        }
    return figures


def qe_build_appendix_a() -> dict[str, Any]:
    """Structured Bell inequality measurement table from Page 11 (verified verbatim against PDF)."""
    return {
        "type": "table",
        "variant": "compact",
        "caption": "Experimental CHSH Bell inequality measurements across all 16 half-waveplate configurations ($S = 2.1480 \\pm 0.04$, $|S| = 2.15 \\pm 0.04 > 2$).",
        "headers": [
            "$\\alpha$ (°)",
            "$\\beta$ (°)",
            "$\\mathrm{HWP}_A$ (°)",
            "$\\mathrm{HWP}_B$ (°)",
            "$r_{AB} \\pm \\Delta r_{AB}$",
            "$\\Sigma r_{AB}$",
            "$pr \\pm \\Delta pr$",
            "$E(\\alpha_A, \\alpha_B)$",
        ],
        "rows": [
            ["0", "14", "0", "7", "2.53 ± 0.02", "6.75 ± 0.06", "0.375 ± 0.004", "0.86 ± 0.010"],
            ["0", "14", "0", "52", "0.21 ± 0.01", "6.75 ± 0.06", "0.031 ± 0.001", "0.86 ± 0.010"],
            ["0", "14", "45", "7", "0.27 ± 0.01", "6.75 ± 0.06", "0.040 ± 0.001", "0.86 ± 0.010"],
            ["0", "14", "45", "52", "3.74 ± 0.02", "6.75 ± 0.06", "0.554 ± 0.003", "0.86 ± 0.010"],
            ["0", "76", "0", "38", "0.23 ± 0.01", "6.89 ± 0.07", "0.033 ± 0.001", "−0.83 ± 0.010"],
            ["0", "76", "0", "83", "2.52 ± 0.02", "6.89 ± 0.07", "0.366 ± 0.003", "−0.83 ± 0.010"],
            ["0", "76", "45", "38", "3.77 ± 0.03", "6.89 ± 0.07", "0.547 ± 0.004", "−0.83 ± 0.010"],
            ["0", "76", "45", "83", "0.37 ± 0.01", "6.89 ± 0.07", "0.054 ± 0.001", "−0.83 ± 0.010"],
            ["45", "14", "22.5", "7", "1.56 ± 0.01", "6.46 ± 0.04", "0.241 ± 0.002", "0.13 ± 0.007"],
            ["45", "14", "22.5", "52", "1.86 ± 0.01", "6.46 ± 0.04", "0.288 ± 0.002", "0.13 ± 0.007"],
            ["45", "14", "67.5", "7", "0.94 ± 0.01", "6.46 ± 0.04", "0.146 ± 0.002", "0.13 ± 0.007"],
            ["45", "14", "67.5", "52", "2.10 ± 0.01", "6.46 ± 0.04", "0.325 ± 0.002", "0.13 ± 0.007"],
            ["45", "76", "22.5", "38", "2.60 ± 0.02", "6.34 ± 0.05", "0.410 ± 0.005", "0.33 ± 0.009"],
            ["45", "76", "22.5", "83", "0.81 ± 0.01", "6.34 ± 0.05", "0.128 ± 0.002", "0.33 ± 0.009"],
            ["45", "76", "67.5", "38", "1.31 ± 0.01", "6.34 ± 0.05", "0.207 ± 0.002", "0.33 ± 0.009"],
            ["45", "76", "67.5", "83", "1.62 ± 0.01", "6.34 ± 0.05", "0.256 ± 0.002", "0.33 ± 0.009"],
        ],
    }


def qe_build_appendix_b(page12: dict[str, Any]) -> dict[str, Any]:
    """Extract the 27-row single-photon interference table directly from Page 12."""
    lines = [
        l for l in page12["cleanLines"]
        if l["yTop"] > 135.0
    ]
    rows_by_y: list[list[dict[str, Any]]] = []
    for l in sorted(lines, key=lambda item: (item["yTop"], item["x"])):
        if not rows_by_y or abs(l["yTop"] - rows_by_y[-1][0]["yTop"]) > 6.0:
            rows_by_y.append([l])
        else:
            rows_by_y[-1].append(l)

    rows: list[list[str]] = []
    for grp in rows_by_y:
        grp.sort(key=lambda item: item["x"])
        vals = [g["text"].strip() for g in grp if g["text"].strip()]
        if len(vals) == 3:
            rows.append(vals)
    return {
        "type": "table",
        "caption": "Recorded and linear-decay-corrected single-photon interference coincidence counts across piezoelectric voltage steps.",
        "headers": ["Voltage (V)", "Raw Data", "Corrected for Decay"],
        "rows": rows,
    }


def qe_build_appendix_c(pages_13_to_18: list[dict[str, Any]]) -> dict[str, Any]:
    """Reconstruct the Python analysis script cleanly from Pages 13–18."""
    code_lines: list[str] = []
    for page in pages_13_to_18:
        plines = sorted(page["cleanLines"], key=lambda item: (item["yTop"], item["x"]))
        # Merge fragments that share a baseline (e.g. plt.plot(x_fit, y_fit, 'r-' + ', label='Damped Cosine Fit'))
        merged: list[dict[str, Any]] = []
        for l in plines:
            t = l["text"].rstrip()
            if not t.strip():
                continue
            if l["yTop"] < 98.0 and "Appendix C" in t:
                continue
            if merged and abs(l["yTop"] - merged[-1]["yTop"]) <= 3.0:
                merged[-1]["text"] = merged[-1]["text"] + t.lstrip()
            else:
                merged.append({"text": t, "x": l["x"], "yTop": l["yTop"], "h": l["h"]})

        prev_y: float | None = None
        for item in merged:
            txt = item["text"].strip()
            if "# OP38 Mini Project Code:" in txt:
                continue
            if prev_y is not None and (item["yTop"] - prev_y) > 21.0:
                code_lines.append("")
            indent_spaces = max(0, round((item["x"] - 57.2) / 6.3))
            indent = " " * indent_spaces
            # Rejoin wrapped f-string/list lines cleanly
            if code_lines and code_lines[-1].rstrip().endswith("±") and txt.startswith("{"):
                code_lines[-1] = code_lines[-1] + " " + txt
            elif code_lines and (
                code_lines[-1].rstrip().endswith("fmt='kx', ecolor='blue', capsize=3, linewidth=0.8, label='Raw")
                or (code_lines[-1].rstrip().endswith("label='Raw") and txt == "Data')")
            ):
                code_lines[-1] = code_lines[-1] + " " + txt
            elif code_lines and code_lines[-1].lstrip().startswith("voltages = [") and re.match(r"^\d", txt):
                code_lines.append("    " + txt)
            elif code_lines and code_lines[-1].lstrip().startswith("coincidences_1 = [") and re.match(r"^\d", txt):
                code_lines.append("    " + txt)
            elif code_lines and "coincidences_1 = [coincidences_1[i]" in code_lines[-1] and txt.startswith("range("):
                code_lines[-1] = code_lines[-1] + " " + txt
            elif code_lines and "plt.fill_between" in code_lines[-1] and txt.startswith("color='lightblue'"):
                code_lines.append("    " + txt)
            elif code_lines and "plt.errorbar" in code_lines[-1] and txt.startswith(("xerr=", "yerr=", "fmt=", "coincidences_2")):
                code_lines.append("    " + txt)
            else:
                code_lines.append(f"{indent}{txt}")
            prev_y = item["yTop"]
        code_lines.append("")

    # Trim trailing blank lines
    while code_lines and not code_lines[-1].strip():
        code_lines.pop()

    return {
        "type": "code",
        "language": "python",
        "label": "Python — Quantum Optics Analysis Script",
        "code": "\n".join(code_lines),
    }


def qe_build_appendix_d() -> dict[str, Any]:
    """Structured laboratory risk assessment table from Page 19 (clean domain framing)."""
    return {
        "type": "table",
        "variant": "wrap",
        "caption": "Optical bench and single-photon detector laboratory risk assessment.",
        "headers": [
            "Potential Hazard",
            "People at Risk",
            "Existing Measures",
            "Likelihood",
            "Severity",
            "Residual Risk",
            "Further Action",
        ],
        "rows": [
            [
                "Class 2 laser, accidental eye risks",
                "All within room",
                "Clear labelling of laser, warning to not look into beam",
                "Low",
                "Low",
                "Low",
                "None",
            ],
            [
                "Class 3B laser, accidental eye risks",
                "All within room",
                "Laser interlock, warning to not look into beam and to remove watches, use safety goggles if beam is exposed",
                "Low",
                "Medium",
                "Low",
                "None",
            ],
            [
                "Low ambient lighting exacerbates day-to-day risks of lab working",
                "All within room",
                "Corridors have separate lighting, with regular breaks advised during experiment, general tidiness is recommended to minimise accidental risks",
                "High",
                "Low",
                "Low",
                "None",
            ],
            [
                "High-voltage supply, risk of electrocution",
                "Anyone using power supply",
                "Minimal access to front-end of power supply, with coverings and marked warnings where necessary",
                "Low",
                "Low",
                "Low",
                "None",
            ],
            [
                "Exposing photon detectors to ambient lighting can easily cause damage",
                "Anyone using photon detectors",
                "Devices are interlocked with the room light, note to only operate with protective cap or red filter",
                "Medium",
                "Medium",
                "Low",
                "None",
            ],
        ],
    }


def parse_quantum_entanglement_work(
    slug: str,
    pdf_path: Path,
    meta_override: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Parse Roman-numeral quantum optics manuscript with Cambria Math equations, 7 figures, tables & code."""
    with tempfile.TemporaryDirectory() as tmpdir:
        raw_doc = run_swift_extractor(pdf_path, tmpdir, "figures")
        pages = raw_doc["pages"]
        for page in pages:
            page_h = page["height"]
            filtered = apply_page_annotations(page)
            page["cleanLines"] = [
                l for l in filtered
                if l["yTop"] >= 50.0 and l["yTop"] <= page_h - 58.0
                and not is_page_number_line(l, page["width"], page_h)
            ]
            page["twoCol"] = detect_page_columns(page["cleanLines"], page["width"], page_h)

        figures_by_id = qe_crop_figures(pages, slug)

    # Exact display equation zones (page, col, y0, y1, block_dict)
    eq_zones: list[dict[str, Any]] = [
        {"page": 2, "col": "left", "y0": 485, "y1": 508, "block": {
            "type": "equation", "number": "1", "label": "Equation (1) · SPDC Energy Conservation",
            "latex": r"\hbar\omega_p = \hbar\omega_1 + \hbar\omega_2",
            "caption": "Conservation of photon energy between the pump (p) and down-converted signal and idler photons.",
        }},
        {"page": 2, "col": "left", "y0": 512, "y1": 542, "block": {
            "type": "equation", "number": "2", "label": "Equation (2) · Phase-Matching Momentum Conservation",
            "latex": r"\hbar\vec{k}_p = \hbar\vec{k}_1 + \hbar\vec{k}_2",
            "caption": "Phase-matching condition governing emission geometry of the entangled photon pair.",
        }},
        {"page": 2, "col": "left", "y0": 606, "y1": 646, "block": {
            "type": "equation", "number": "3", "label": "Equation (3) · Dispersion Relation",
            "latex": r"k_i = \frac{\omega_i n_i}{c}",
            "caption": "Wavevector magnitude inside the birefringent crystal for refractive index $n_i$.",
        }},
        {"page": 3, "col": "right", "y0": 192, "y1": 234, "block": {
            "type": "equation", "number": "4", "label": "Equation (4) · Detector Quantum Efficiency",
            "latex": r"\eta_i = \frac{R_{ij}}{R_j}",
            "caption": "Lower-bound quantum efficiency estimate for detector $i$ from coincidence count $R_{ij}$ and single count $R_j$.",
        }},
        {"page": 4, "col": "left", "y0": 205, "y1": 238, "block": {
            "type": "equation", "number": "5", "label": "Equation (5) · Poisson Photon Statistics",
            "latex": r"P(n) = \frac{1}{n!}\mu^n e^{-\mu}",
            "caption": "Probability of detecting $n$ photons within time window $\\Delta t$ for mean count $\\mu = r \\cdot \\Delta t$.",
        }},
        {"page": 4, "col": "right", "y0": 190, "y1": 216, "block": {
            "type": "equation", "number": "6", "label": "Equation (6) · Accidental Coincidence Rate",
            "latex": r"N_C = r_1 r_2 \Delta t",
            "caption": "Theoretical accidental coincidence rate for uncorrelated photon count rates $r_1, r_2$ within window $\\Delta t$.",
        }},
        {"page": 4, "col": "right", "y0": 642, "y1": 706, "block": {
            "type": "equation", "number": "7–10", "label": "Equations (7)–(10) · Linear Window Fit Coefficients",
            "latex": r"\begin{aligned} A_{\mathrm{Theoretical}} &= 6.2 \pm 1.1 \\ A_{\mathrm{Experimental}} &= 7.3 \pm 0.3 \\ B_{\mathrm{Theoretical}} &= 0 \\ B_{\mathrm{Experimental}} &= 35 \pm 7 \end{aligned}",
            "caption": "Linear regression gradient $A$ and zero-window intercept $B$ (in Hz) comparing Poisson theory against experiment.",
        }},
        {"page": 5, "col": "right", "y0": 218, "y1": 244, "block": {
            "type": "equation", "number": "11", "label": "Equation (11) · Classical Click Probability",
            "latex": r"p = \varepsilon P \Delta t",
            "caption": "Single-photon detector click probability proportional to incident power $P$ and coincidence window $\\Delta t$.",
        }},
        {"page": 5, "col": "right", "y0": 268, "y1": 302, "block": {
            "type": "equation", "number": "12", "label": "Equation (12) · Detection Proportionality Coefficient",
            "latex": r"\varepsilon = \frac{\eta}{h f}",
            "caption": "Proportionality coefficient relating incident optical power to photon detection probability.",
        }},
        {"page": 5, "col": "right", "y0": 364, "y1": 458, "block": {
            "type": "equation", "number": "13", "label": "Equation (13) · Classical Second-Order Coherence",
            "latex": r"g^{(2)}(0) := \frac{N_{AC}}{N_A N_C} = N \sum_{i=1}^{N} P_i^2 \bigg/ \left(\sum_{i=1}^{N} P_i\right)^2",
            "caption": "Second-order coherence function expressed in terms of classical intensity fluctuations $P_i$.",
        }},
        {"page": 5, "col": "right", "y0": 650, "y1": 698, "block": {
            "type": "equation", "number": "14", "label": "Equation (14) · Normalised Coherence Expression",
            "latex": r"g^{(2)}(0) = N \sum_{i=1}^{N} P_i^2",
            "caption": "Simplified second-order coherence using normalisation $\\sum_{i=1}^{N} P_i = 1$.",
        }},
        {"page": 5, "col": "right", "y0": 725, "y1": 782, "block": {
            "type": "equation", "number": "15", "label": "Equation (15) · Classical Cauchy–Schwarz Lower Bound",
            "latex": r"\frac{1}{N}\sum_{i=1}^{N} P_i^2 \ge \left(\frac{1}{N}\sum_{i=1}^{N} P_i\right)^2 \implies \sum_{i=1}^{N} P_i^2 \ge \frac{1}{N} \implies g^{(2)}(0) \ge 1",
            "caption": "Universal classical lower bound satisfied by all classical continuous-wave light sources.",
        }},
        {"page": 6, "col": "left", "y0": 380, "y1": 490, "block": {
            "type": "equation", "number": "16", "label": "Equation (16) · Heralded Second-Order Coherence",
            "latex": r"\begin{aligned} p_A^{\mathrm{Conditional}} &= \frac{n_{AB}}{n_B}, \qquad p_C^{\mathrm{Conditional}} = \frac{n_{BC}}{n_B} \\ n_{AC}^{\mathrm{Conditional}} &= \frac{n_{ABC}}{n_B} \\ g^{(2)}(0) &= \frac{r_{ABC} r_B}{r_{AB} r_{BC}} \end{aligned}",
            "caption": "Bayes-conditioned heralding probabilities and experimental count-rate estimator for $g^{(2)}(0)$.",
        }},
        {"page": 6, "col": "right", "y0": 704, "y1": 742, "block": {
            "type": "equation", "number": "17", "label": "Equation (17) · Algebraic CHSH Identity",
            "latex": r"a_0 b_0 + a_0 b_1 + a_1 b_0 - a_1 b_1 = (a_0 + a_1) b_0 + (a_0 - a_1) b_1",
            "caption": "Factorisation for local binary hidden-variable outcomes $a_i, b_j \\in \\{\\pm 1\\}$.",
        }},
        {"page": 7, "col": "left", "y0": 115, "y1": 164, "block": {
            "type": "equation", "number": "18", "label": "Equation (18) · CHSH Bell Inequality",
            "latex": r"\begin{aligned} |S| &= |\langle a_0 b_0 \rangle + \langle a_0 b_1 \rangle + \langle a_1 b_0 \rangle - \langle a_1 b_1 \rangle| \\ |S| &\le 2 \end{aligned}",
            "caption": "Upper bound imposed by local hidden-variable realism.",
        }},
        {"page": 7, "col": "left", "y0": 448, "y1": 490, "block": {
            "type": "equation", "number": "19", "label": "Equation (19) · Correlation Expectation Value",
            "latex": r"E(a_i, b_j) := \langle a_i b_j \rangle = pr_{AB} - pr_{AD} - pr_{CB} + pr_{CD}",
            "caption": "Joint-detection correlation estimator over coincident detector pairs.",
        }},
        {"page": 7, "col": "left", "y0": 638, "y1": 726, "block": {
            "type": "equation", "number": "20", "label": "Equation (20) · Waveplate-Normalised Probability",
            "latex": r"pr_{AB}\!\left(\frac{a_i}{2}, \frac{b_j}{2}\right) = \frac{r_{AB}\!\left(\frac{a_i}{2}, \frac{b_j}{2}\right)}{r_{AB}\!\left(\frac{a_i}{2}, \frac{b_j}{2}\right) + r_{AB}\!\left(\frac{a_i}{2}, \frac{b_j}{2} + \frac{\pi}{4}\right) + r_{AB}\!\left(\frac{a_i}{2} + \frac{\pi}{4}, \frac{b_j}{2}\right) + r_{AB}\!\left(\frac{a_i}{2} + \frac{\pi}{4}, \frac{b_j}{2} + \frac{\pi}{4}\right)}",
            "caption": "Normalised joint detection probability eliminating unequal detector efficiency bias.",
        }},
        {"page": 7, "col": "right", "y0": 78, "y1": 110, "block": {
            "type": "equation", "number": "21", "label": "Equation (21) · Maximally Entangled Bell State",
            "latex": r"|\psi\rangle = \frac{1}{\sqrt{2}}\big(|01\rangle - |10\rangle\big)",
            "caption": "Singlet polarisation-entangled state prepared via Type-II SPDC.",
        }},
        {"page": 7, "col": "right", "y0": 146, "y1": 205, "block": {
            "type": "equation", "number": "22", "label": "Equation (22) · Optimal Measurement Operators",
            "latex": r"\begin{aligned} A_0 &= \sigma_z; \quad A_1 = \sigma_x \\ B_0 &= -\frac{1}{\sqrt{2}}(\sigma_x + \sigma_z); \quad B_1 = \frac{1}{\sqrt{2}}(\sigma_x - \sigma_z) \end{aligned}",
            "caption": "Pauli observable bases maximising quantum CHSH violation.",
        }},
        {"page": 7, "col": "right", "y0": 242, "y1": 302, "block": {
            "type": "equation", "number": "23", "label": "Equation (23) · Born-Rule Quantum Correlations",
            "latex": r"\begin{aligned} E(a_0, b_0) = E(a_0, b_1) = E(a_1, b_0) &= \frac{1}{\sqrt{2}} \\ E(a_1, b_1) &= -\frac{1}{\sqrt{2}} \end{aligned}",
            "caption": "Quantum expectation values yielding Tsirelson's bound $|S| = 2\\sqrt{2} > 2$.",
        }},
        {"page": 7, "col": "right", "y0": 532, "y1": 558, "block": {
            "type": "equation", "number": "24", "label": "Equation (24) · Ideal Pure-State Angles",
            "latex": r"a_0 = 0^\circ;\quad a_1 = 45^\circ;\quad b_0 = 22.5^\circ;\quad b_1 = 67.5^\circ",
            "caption": "Theoretical angle configuration for maximal Bell violation.",
        }},
        {"page": 7, "col": "right", "y0": 622, "y1": 648, "block": {
            "type": "equation", "number": "25", "label": "Equation (25) · Experimental Angle Configuration",
            "latex": r"a_0 = 0^\circ;\quad a_1 = 45^\circ;\quad b_0 = 14^\circ;\quad b_1 = 76^\circ",
            "caption": "Optimised experimental polariser settings for the mixed SPDC state.",
        }},
        {"page": 8, "col": "left", "y0": 510, "y1": 548, "block": {
            "type": "equation", "number": "26", "label": "Equation (26) · Single-Photon Interference Probability",
            "latex": r"pr(\varphi) = \frac{1 + \cos(\varphi)}{2}",
            "caption": "Mach–Zehnder detection probability as a function of relative optical phase $\\varphi$.",
        }},
        {"page": 8, "col": "left", "y0": 612, "y1": 636, "block": {
            "type": "equation", "number": "27", "label": "Equation (27) · Piezoelectric Phase Scaling",
            "latex": r"\varphi \propto \Delta L \propto V",
            "caption": "Linear proportionality between optical phase shift, mirror displacement $\\Delta L$, and drive voltage $V$.",
        }},
        {"page": 8, "col": "right", "y0": 88, "y1": 122, "block": {
            "type": "equation", "number": "28", "label": "Equation (28) · Voltage-to-Displacement Calibration",
            "latex": r"S.F = \frac{633\ \mathrm{nm}}{39\ \mathrm{V}} = 16.2 \pm 0.8\ \mathrm{nm/V}",
            "caption": "Piezo calibration factor obtained using the $633\\ \\mathrm{nm}$ alignment laser.",
        }},
        {"page": 8, "col": "right", "y0": 450, "y1": 474, "block": {
            "type": "equation", "number": "29", "label": "Equation (29) · Damped Sinusoidal Fit Model",
            "latex": r"\mathrm{coincidence} = A \cdot \cos(B \cdot V + C) + D",
            "caption": "Modulated cosine model with linear drift terms $A(V)$ and $D(V)$.",
        }},
        {"page": 8, "col": "right", "y0": 502, "y1": 562, "block": {
            "type": "equation", "number": "30–33", "label": "Equations (30)–(33) · Fitted Fringe Parameters",
            "latex": r"\begin{aligned} A &= -0.061 V + 8.3 \\ B &= 0.134 \\ C &= -2.25 \\ D &= 0.018 V + 64 \end{aligned}",
            "caption": "Non-linear least-squares fit parameters extracted from the decay-corrected interference fringes.",
        }},
        {"page": 8, "col": "right", "y0": 604, "y1": 634, "block": {
            "type": "equation", "number": "34", "label": "Equation (34) · Fringe Voltage Period",
            "latex": r"\Delta V_{\mathrm{quantum}} = \frac{2\pi}{B} = 47 \pm 2\ \mathrm{V}",
            "caption": "Fitted voltage spacing across one interference fringe period.",
        }},
        {"page": 8, "col": "right", "y0": 672, "y1": 710, "block": {
            "type": "equation", "number": "35", "label": "Equation (35) · Measured SPDC Photon Wavelength",
            "latex": r"\begin{aligned} \lambda_{\mathrm{SPDC}} &= (47 \pm 2) \times (16.2 \pm 0.8)\ \mathrm{nm} \\ &= 760 \pm 50\ \mathrm{nm} \end{aligned}",
            "caption": "Reconstructed single-photon wavelength consistent with $810\\ \\mathrm{nm}$ NIR down-converted photons.",
        }},
    ]

    table1_block = {
        "type": "table",
        "caption": "Table 1: Measured quantum efficiencies of each single-photon detector.",
        "headers": ["Detector", "Quantum Efficiency (%)"],
        "rows": [
            ["A", "11.1 ± 0.5"],
            ["B", "18.6 ± 0.8"],
            ["C", "11.5 ± 0.3"],
            ["D", "15.6 ± 0.6"],
        ],
    }

    table2_block = {
        "type": "table",
        "caption": "Table 2: Measured coincidence count rates for corresponding detector combinations.",
        "headers": ["Count Rate", "Measured Rate (Hz)"],
        "rows": [
            ["$r_{ABC}$", "0.0015 ± 0.0005"],
            ["$r_B$", "49.1 ± 0.5"],
            ["$r_{AB}$", "0.98 ± 0.02"],
            ["$r_{BC}$", "2.85 ± 0.04"],
        ],
    }

    # Build ordered stream of body lines for Pages 1–10 (stopping at X. REFERENCES)
    # Suppress figure boxes, figure captions, tables, Page 6 top Eq(15) continuation, and Page 1 front matter
    suppression_boxes = [
        # (page, col, y0, y1)
        (2, "right", 275, 646),   # Fig 1 graphic + caption
        (3, "left", 50, 448),     # Fig 2A & 2B graphics + captions
        (3, "right", 432, 526),   # Table 1
        (4, "left", 574, 720),    # Fig 3 graphic + caption
        (5, "left", 122, 380),    # Fig 4 graphic + caption
        (6, "left", 52, 124),     # Eq (15) continuation from Page 5
        (6, "left", 580, 662),    # Table 2
        (9, "left", 50, 550),     # Fig 5 & Fig 6 graphics + captions
    ]

    def in_box(pnum: int, col: str, y: float, box: tuple[int, str, float, float]) -> bool:
        return pnum == box[0] and col == box[1] and (box[2] - 2.0 <= y <= box[3] + 2.0)

    ordered_items: list[dict[str, Any]] = []
    references_lines: list[dict[str, Any]] = []
    in_references = False

    for page in pages[:10]:
        pnum = page["pageNumber"]
        page_w = page["width"]
        two_col = page["twoCol"]
        # Find where Page 1 front matter ends ("I. INTRODUCTION")
        p1_start_y = 0.0
        if pnum == 1:
            for l in page["cleanLines"]:
                if "I. INTRODUCTION" in l["text"]:
                    p1_start_y = l["yTop"] - 2.0
                    break

        page_lines: list[dict[str, Any]] = []
        for l in page["cleanLines"]:
            if pnum == 1 and l["yTop"] < p1_start_y:
                continue
            l_txt = l["text"].strip()
            # Filter tiny Cambria-Math diacritic/limit overlay fragments and Page 7 Eq(20) overhang
            if l["w"] < 20.0 and l_txt in ("6⃗", "⃗", "666⃗", "=", "&", "&>%", '"', "C", "D", "+"):
                continue
            if pnum == 7 and l_txt == "4,":
                continue
            col = assign_column(l, page_w, two_col)
            col_rank = 0 if col == "full" else (1 if col == "left" else 2)
            lc = dict(l)
            lc["_page"] = pnum
            lc["_col"] = col
            lc["_colRank"] = col_rank
            page_lines.append(lc)

        page_lines.sort(key=lambda item: (item["_colRank"], item["yTop"], item["x"]))

        # Inject synthetic anchors for suppressed figures/tables/equations at their exact y-positions
        placed_zones: set[int] = set()
        for l in page_lines:
            txt = l["text"].strip()
            if pnum == 10 and "X. REFERENCES" in txt:
                in_references = True
                continue
            if in_references:
                references_lines.append(l)
                continue

            col = l["_col"]
            y = l["yTop"]

            # Table 1 anchor
            if pnum == 3 and col == "right" and txt.startswith("TABLE 1:"):
                if not any(it.get("_tag") == "table1" for it in ordered_items):
                    ordered_items.append({"_kind": "block", "_tag": "table1", "block": table1_block})
                continue
            # Table 2 anchor
            if pnum == 6 and col == "left" and txt.startswith("TABLE 2:"):
                if not any(it.get("_tag") == "table2" for it in ordered_items):
                    ordered_items.append({"_kind": "block", "_tag": "table2", "block": table2_block})
                continue
            # Figure 2A & 2B anchor at top of Page 3 left col
            if pnum == 3 and col == "left" and "(TOP) FIGURE 2A:" in txt:
                if not any(it.get("_tag") == "fig2" for it in ordered_items):
                    if "2A" in figures_by_id:
                        ordered_items.append({"_kind": "block", "_tag": "fig2", "block": figures_by_id["2A"]})
                    if "2B" in figures_by_id:
                        ordered_items.append({"_kind": "block", "_tag": "fig2b", "block": figures_by_id["2B"]})
                continue

            # Check equation zones
            eq_hit = False
            for ez_idx, ez in enumerate(eq_zones):
                if pnum == ez["page"] and col == ez["col"] and (ez["y0"] <= y <= ez["y1"]):
                    if ez_idx not in placed_zones:
                        placed_zones.add(ez_idx)
                        ordered_items.append({"_kind": "block", "block": ez["block"]})
                    eq_hit = True
                    break
            if eq_hit:
                continue

            # Check suppression boxes
            if any(in_box(pnum, col, y, b) for b in suppression_boxes):
                continue

            ordered_items.append({"_kind": "line", "line": l})

    # Merge two-line Roman-numeral major headings ("II. SPONTANEOUS..." + "DOWN-CONVERSION (SPDC)",
    # "VI. VIOLATION OF BELL’S" + "INEQUALITY")
    merged_stream: list[dict[str, Any]] = []
    i = 0
    while i < len(ordered_items):
        cur = ordered_items[i]
        if cur["_kind"] == "line":
            t = cur["line"]["text"].strip()
            if (
                i + 1 < len(ordered_items)
                and ordered_items[i + 1]["_kind"] == "line"
                and QE_MAJOR_HEADING_RE.match(t)
                and ordered_items[i + 1]["line"]["_page"] == cur["line"]["_page"]
                and ordered_items[i + 1]["line"]["_col"] == cur["line"]["_col"]
                and ordered_items[i + 1]["line"]["h"] >= 13.0
                and ordered_items[i + 1]["line"]["text"].strip().isupper()
            ):
                nxt_t = ordered_items[i + 1]["line"]["text"].strip()
                combined_line = dict(cur["line"])
                combined_line["text"] = f"{t} {nxt_t}"
                merged_stream.append({"_kind": "line", "line": combined_line})
                i += 2
                continue
        merged_stream.append(cur)
        i += 1

    # Segment into sections, paragraphs, equations, tables, and figures
    sections: list[dict[str, Any]] = []
    current_section: dict[str, Any] | None = None
    para_lines: list[dict[str, Any]] = []
    placed_figs: set[str] = set()

    def ensure_sec(sec_id: str, number: str, title_txt: str, level: int = 2) -> dict[str, Any]:
        sec = {
            "id": sec_id,
            "number": number,
            "title": title_txt,
            "level": level,
            "blocks": [],
        }
        sections.append(sec)
        return sec

    def format_roman_title(raw_t: str) -> str:
        t = raw_t.strip().title()
        for acro_lo, acro_hi in (
            ("Spdc", "SPDC"),
            ("Bell’S", "Bell’s"),
            (" Of ", " of "),
            (" The ", " the "),
        ):
            t = t.replace(acro_lo, acro_hi)
        return t

    def flush_para() -> None:
        nonlocal para_lines
        if not para_lines or current_section is None:
            para_lines = []
            return
        joined = dehyphenate_and_join([item["text"] for item in para_lines])
        joined = clean_qe_inline_math(joined)
        if joined:
            blocks = current_section["blocks"]
            if (
                blocks
                and blocks[-1]["type"] == "paragraph"
                and not re.search(r"[.!?:]$", blocks[-1]["text"].rstrip())
                and re.match(r"^[a-z0-9($\[]", joined)
            ):
                prev_txt = blocks[-1]["text"].rstrip()
                if prev_txt.endswith("-"):
                    blocks[-1]["text"] = prev_txt[:-1] + joined
                else:
                    blocks[-1]["text"] = prev_txt + " " + joined
                blocks[-1]["text"] = blocks[-1]["text"].replace("$\\Delta V =$ $39 \\pm 2\\ \\mathrm{V}$", "$\\Delta V = 39 \\pm 2\\ \\mathrm{V}$")
            else:
                blocks.append({"type": "paragraph", "text": joined})
        para_lines = []

    for item in merged_stream:
        if item["_kind"] == "block":
            flush_para()
            blk = item["block"]
            if blk.get("type") == "figure":
                placed_figs.add(blk["number"])
            if current_section is not None:
                current_section["blocks"].append(blk)
            continue

        line = item["line"]
        txt = line["text"].strip()
        if not txt:
            continue

        m_sub = QE_SUB_HEADING_RE.match(txt)
        if m_sub and line["h"] >= 12.8:
            flush_para()
            sub_num = m_sub.group(1)
            sub_title = clean_inline_artifacts(m_sub.group(2).strip())
            current_section = ensure_sec(
                f"sec-{slug_to_id(sub_num)}-{slug_to_id(sub_title)}",
                sub_num,
                sub_title,
                level=3,
            )
            continue

        m_maj = QE_MAJOR_HEADING_RE.match(txt)
        if m_maj and line["h"] >= 12.8 and txt.upper() == txt:
            flush_para()
            maj_num = m_maj.group(1)
            maj_title = format_roman_title(m_maj.group(2))
            current_section = ensure_sec(
                f"sec-{slug_to_id(maj_num)}-{slug_to_id(maj_title)}",
                maj_num,
                maj_title,
                level=2,
            )
            continue

        if para_lines:
            prev = para_lines[-1]
            same_col = prev["_page"] == line["_page"] and prev["_col"] == line["_col"]
            v_gap = (line["yTop"] - (prev["yTop"] + prev["h"])) if same_col else 0.0
            if not same_col or v_gap > 16.0:
                flush_para()
        para_lines.append(line)

    flush_para()

    # Insert Figures 1, 3, 4, 5, 6 immediately after the paragraph where they are first cited
    for sec in sections:
        new_blocks: list[dict[str, Any]] = []
        for blk in sec["blocks"]:
            new_blocks.append(blk)
            if blk.get("type") == "paragraph":
                cited = re.findall(r"\bFigure\s+([1-6])\b", blk["text"])
                for fnum in cited:
                    if fnum in figures_by_id and fnum not in placed_figs:
                        new_blocks.append(figures_by_id[fnum])
                        placed_figs.add(fnum)
        sec["blocks"] = new_blocks

    # Parse X. REFERENCES (Page 10)
    references: list[dict[str, str]] = []
    ref_num_cur: str | None = None
    ref_buf: list[str] = []

    def flush_qe_ref() -> None:
        nonlocal ref_num_cur, ref_buf
        if ref_num_cur is not None and ref_buf:
            joined = dehyphenate_and_join(ref_buf)
            # Rejoin line-wrapped Wikipedia URL in ref xii
            joined = re.sub(r"(https?://\S+_)\s+([a-z0-9_\-]+)", r"\1\2", joined)
            references.append({"number": ref_num_cur, "text": joined})
        ref_num_cur = None
        ref_buf = []

    for rl in references_lines:
        rt = rl["text"].strip()
        if not rt:
            continue
        m_r = QE_ROMAN_REF_RE.match(rt)
        if m_r and rl["x"] < 340.0:
            flush_qe_ref()
            r_int = ROMAN_TO_INT.get(m_r.group(1).lower(), len(references) + 1)
            ref_num_cur = str(r_int)
            ref_buf = [m_r.group(2).strip()]
        elif re.fullmatch(r"(?:xiii|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)\.", rt, re.I) and rl["x"] < 340.0:
            flush_qe_ref()
            r_int = ROMAN_TO_INT.get(rt[:-1].lower(), len(references) + 1)
            ref_num_cur = str(r_int)
            ref_buf = []
        else:
            ref_buf.append(rt)
    flush_qe_ref()

    # Append Appendices A–D
    sections.append({
        "id": "appendix-a",
        "number": "Appendix A",
        "title": "Appendix A — Experimental Violation of Bell’s Inequality",
        "level": 2,
        "blocks": [qe_build_appendix_a()],
    })
    sections.append({
        "id": "appendix-b",
        "number": "Appendix B",
        "title": "Appendix B — Single-Photon Interference Measurements",
        "level": 2,
        "blocks": [qe_build_appendix_b(pages[11])],
    })
    sections.append({
        "id": "appendix-c",
        "number": "Appendix C",
        "title": "Appendix C — Python Analysis Code",
        "level": 2,
        "blocks": [qe_build_appendix_c(pages[12:18])],
    })
    sections.append({
        "id": "appendix-d",
        "number": "Appendix D",
        "title": "Appendix D — Laboratory Risk Assessment",
        "level": 2,
        "blocks": [qe_build_appendix_d()],
    })

    # Metadata overrides (strictly non-student-ish domain framing & year-only dates)
    title = meta_override.get(
        "title",
        "Beyond Classical Physics: Investigating Quantum Entanglement and Single-Photon Interference",
    )
    authors = meta_override.get("authors", ["Aaditya Deshmukh"])
    venue = meta_override.get("venue", "Department of Physics, University of Oxford")
    year = normalize_year_only(meta_override.get("year") or "2024", "2024")
    date_str = normalize_year_only(meta_override.get("date") or year, year)
    abstract_katex = meta_override.get(
        "abstract",
        "This experiment tests three non-classical signatures of light: photon antibunching via second-order coherence, Bell-inequality violation, and single-photon Mach–Zehnder interference. The measured value of $g^{(2)}(0) = 0.009 \\pm 0.003 < 1$ confirms photon antibunching, a uniquely quantum effect indicating the emission of light as individual photons. Additionally, the Bell parameter $|S| = 2.15 \\pm 0.04 > 2$ exceeds the classical bound, confirming quantum nonlocality and entanglement. Together, these results reinforce the validity of quantum mechanics and lay the groundwork for emerging quantum technologies.",
    )
    if slug == "quantum_entanglement":
        abstract_katex = abstract_katex.replace(
            "This work investigates fundamental quantum optical phenomena: testing the discrete nature of light by measuring second-order coherence, verifying quantum entanglement through violating Bell’s inequality, and demonstrating wave-particle duality of a single photon via Mach–Zehnder interferometry.",
            "This experiment tests three non-classical signatures of light: photon antibunching via second-order coherence, Bell-inequality violation, and single-photon Mach–Zehnder interference.",
        )
    abstract_plain = (meta_override.get("abstractPlain") or abstract_katex).replace(
        "This work investigates fundamental quantum optical phenomena: testing the discrete nature of light by measuring second-order coherence, verifying quantum entanglement through violating Bell’s inequality, and demonstrating wave-particle duality of a single photon via Mach–Zehnder interferometry.",
        "This experiment tests three non-classical signatures of light: photon antibunching via second-order coherence, Bell-inequality violation, and single-photon Mach–Zehnder interference.",
    )
    category_str = meta_override.get("category", "Quantum Optics")
    sublabel_str = meta_override.get("sublabel", "Entanglement & Photons")
    placard_label_str = (
        "Quantum Optics — Entanglement"
        if slug == "quantum_entanglement"
        else meta_override.get("placardLabel", "Quantum Optics — Entanglement")
    )
    short_title_str = (
        "Quantum Entanglement & Single-Photon Interference"
        if slug == "quantum_entanglement"
        else meta_override.get("shortTitle", title)
    )
    abstract_label_str = (
        "Abstract"
        if slug == "quantum_entanglement"
        else meta_override.get("abstractLabel", "Abstract")
    )
    tags = meta_override.get("tags", [
        "Quantum Optics",
        "SPDC Entanglement",
        "CHSH Bell Inequality",
        "Photon Antibunching",
        "Single-Photon Interference",
    ])
    metrics = meta_override.get("metrics", [])

    # Word count & reading time
    total_words = len(abstract_katex.split())
    for sec in sections:
        for blk in sec["blocks"]:
            btype = blk.get("type")
            if btype == "paragraph":
                total_words += len(blk.get("text", "").split())
            elif btype == "figure":
                total_words += len(blk.get("caption", "").split())
            elif btype == "table":
                total_words += len(blk.get("caption", "").split())
                for row in blk.get("rows", []):
                    total_words += sum(len(str(c).split()) for c in row)
            elif btype == "code":
                total_words += len(blk.get("code", "").split())
    reading_mins = max(1, round(total_words / 210))

    toc: list[dict[str, Any]] = [{"id": "section-abstract", "number": "", "title": "Abstract", "level": 2}]
    for sec in sections:
        if sec["id"].startswith("appendix-"):
            continue
        toc.append({
            "id": sec["id"],
            "number": sec["number"],
            "title": sec["title"],
            "level": sec["level"],
        })
    if references:
        toc.append({"id": "section-references", "number": "X", "title": "References", "level": 2})
    for sec in sections:
        if sec["id"].startswith("appendix-"):
            toc.append({
                "id": sec["id"],
                "number": sec["number"],
                "title": sec["title"],
                "level": sec["level"],
            })

    figures_ordered = [
        figures_by_id[k] for k in ("1", "2A", "2B", "3", "4", "5", "6") if k in figures_by_id
    ]

    article_doc: dict[str, Any] = {
        "slug": slug,
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": "",
        "category": category_str,
        "sublabel": sublabel_str,
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "wordCount": total_words,
        "tags": tags,
        "metrics": metrics,
        "abstract": abstract_katex,
        "referencesSectionNumber": "X",
        "toc": toc,
        "sections": sections,
        "acknowledgements": [],
        "references": references,
        "figures": figures_ordered,
    }
    if placard_label_str:
        article_doc["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        article_doc["featured"] = bool(meta_override["featured"])

    summary_snippet = meta_override.get("summary") or (
        abstract_plain.split(". ")[0] + "." if ". " in abstract_plain else abstract_plain[:220]
    )

    content_entry_patch: dict[str, Any] = {
        "slug": slug,
        "format": "article",
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "category": category_str,
        "sublabel": sublabel_str,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": "",
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "tags": tags,
        "abstract": abstract_plain,
        "summary": summary_snippet,
        "hasFullArticle": True,
        "previewOnly": False,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": "",
    }
    if placard_label_str:
        content_entry_patch["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        content_entry_patch["featured"] = bool(meta_override["featured"])
    if meta_override.get("sortDate"):
        content_entry_patch["sortDate"] = str(meta_override["sortDate"])
    if meta_override.get("motif"):
        content_entry_patch["motif"] = str(meta_override["motif"])

    return article_doc, content_entry_patch


EPQ_MAJOR_HEADING_RE = re.compile(r"^(\d+)\s+([A-Za-z].+)$")
EPQ_SUB_HEADING_RE = re.compile(r"^(\d+\.\d+)\s+([A-Za-z].+)$")

# Deterministic mapping from inline footnote numbers (1..46) to 1-based Bibliography indices (1..41)
EPQ_FOOTNOTE_TO_BIB: dict[int, int] = {
    1: 1,    # Einstein 1907
    2: 3,    # Harman 1991
    3: 7,    # Winterberg 1986
    4: 6,    # Pereira 2008
    5: 19,   # Sartori 1996
    6: 1,    # Einstein 1907
    7: 29,   # Ananthaswamy 2017
    8: 30,   # Quantum physics (New Scientist)
    9: 16,   # Feynman 2020
    10: 37,  # Feynman 1964
    11: 28,  # Joseph Ford Quotes
    12: 17,  # Gleick 1998
    13: 4,   # Bohr 1999
    14: 36,  # Arvin Ash 2020
    15: 9,   # Pais 1979
    16: 10,  # Aspect 1999
    17: 39,  # Feynman et al. 1963
    18: 13,  # Aspect 1976
    19: 27,  # Cartlidge 2018
    20: 8,   # Rietdijk 1966
    21: 14,  # Strogatz 2019
    22: 34,  # Professor Dave 2018
    23: 39,  # Feynman et al. 1963
    24: 35,  # World Science Festival 2020
    25: 17,  # Gleick 1998
    26: 26,  # wave-particle duality, uncertainty principle
    27: 39,  # Feynman et al. 1963
    28: 25,  # ISMMS et al. 2022
    29: 15,  # Carroll 2019
    30: 23,  # Wolchover 2016
    31: 39,  # Feynman et al. 1963
    32: 2,   # Michelson & Morley 1928
    33: 33,  # ayuta 2016
    34: 24,  # Marett 2022
    35: 18,  # Rovelli et al. 2019
    36: 11,  # Page & Wootters 1983
    37: 40,  # Einstein 1933
    38: 20,  # Chandrasekhar & Eddington 1983
    39: 12,  # Ives & Stilwell 1941
    40: 6,   # Pereira 2008
    41: 22,  # Rovelli 2008
    42: 38,  # Feynman 1965
    43: 21,  # Quantum Field Theory (SEP)
    44: 32,  # Fermilab 2016
    45: 5,   # He et al. 2016
    46: 31,  # Kurzgesagt 2018
}


def epq_merge_baseline_lines(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sort lines by (yTop, x) and merge same-baseline PDFKit fragments cleanly."""
    sorted_lines = sorted(lines, key=lambda item: (round(item["yTop"], 1), item["x"]))
    merged: list[dict[str, Any]] = []
    for l in sorted_lines:
        txt = l["text"].strip()
        if not txt:
            continue
        if merged and abs(merged[-1]["yTop"] - l["yTop"]) <= 2.2:
            prev_t = merged[-1]["text"].rstrip()
            gap = l["x"] - (merged[-1]["x"] + merged[-1]["w"])
            sep = " " if gap > 1.5 or not prev_t.endswith((" ", "-")) else ""
            merged[-1]["text"] = f"{prev_t}{sep}{txt}".strip()
            merged[-1]["w"] = max(merged[-1]["w"], (l["x"] + l["w"]) - merged[-1]["x"])
            merged[-1]["h"] = max(merged[-1]["h"], l["h"])
        else:
            merged.append(dict(l, text=txt))
    return merged


def epq_parse_bibliography(pages: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Parse Section 7 Bibliography (Pages 27–29) into numbered reference entries with intact URLs."""
    raw_entries: list[str] = []
    cur_buf: list[str] = []

    def flush_ref() -> None:
        nonlocal cur_buf
        if not cur_buf:
            return
        joined = dehyphenate_and_join(cur_buf)
        # Rejoin wrapped URLs split across lines
        joined = re.sub(
            r"(https?://\S+)\s+([A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/?)",
            lambda m: m.group(1) + m.group(2) if m.group(1).endswith(("-", "/")) else m.group(0),
            joined,
        )
        # Clean stray spaces/dropped hyphens in hyphenated URL slugs
        joined = joined.replace(
            "https://physicsworld.com/a/does-general-relativity-violate-determinism-insidecharged-black-holes/",
            "https://physicsworld.com/a/does-general-relativity-violate-determinism-inside-charged-black-holes/",
        ).replace(
            "https://physicsworld.com/a/does-general-relativity-violate-determinism-inside- charged-black-holes/",
            "https://physicsworld.com/a/does-general-relativity-violate-determinism-inside-charged-black-holes/",
        )
        joined = joined.replace(
            "https://blogs.scientificamerican.com/observations/what-does-quantum-theory-actuallytell-us-about-reality/",
            "https://blogs.scientificamerican.com/observations/what-does-quantum-theory-actually-tell-us-about-reality/",
        ).replace(
            "https://blogs.scientificamerican.com/observations/what-does-quantum-theory-actually- tell-us-about-reality/",
            "https://blogs.scientificamerican.com/observations/what-does-quantum-theory-actually-tell-us-about-reality/",
        )
        joined = re.sub(r"\s{2,}", " ", joined).strip()
        if joined:
            raw_entries.append(joined)
        cur_buf = []

    for page in pages[26:29]:
        lines = epq_merge_baseline_lines([
            l for l in page["cleanLines"]
            if 78.0 <= l["yTop"] <= 775.0
        ])
        for l in lines:
            t = l["text"].strip()
            if not t:
                continue
            if re.match(r"^7(?:\.\d+)?\s+", t):
                continue
            if t.startswith("Ø"):
                flush_ref()
                cur_buf = [t.lstrip("Ø").strip()]
            elif cur_buf:
                cur_buf.append(t)
    flush_ref()

    return [{"number": str(idx + 1), "text": txt} for idx, txt in enumerate(raw_entries)]


def epq_format_inline_citations_and_math(text: str) -> str:
    """Replace PDF superscript footnote markers with bracketed [bib] citations and add KaTeX inline math."""
    def bib_ref(fn_num: int) -> str:
        bib = EPQ_FOOTNOTE_TO_BIB.get(fn_num)
        return str(bib) if bib is not None else str(fn_num)

    # Multi-footnote cluster on Page 9: "relativity.1 2" -> "relativity.[1, 3]"
    text = re.sub(
        r"\brelativity\.1\s+2\b",
        f"relativity. [{bib_ref(1)}, {bib_ref(2)}]",
        text,
    )

    # Exact glued superscript footnote anchors extracted from PDFKit lines (Pages 9–24)
    fn_replacements: list[tuple[str, int]] = [
        (r"\bones\.3\b", 3),
        (r"\bTransformations4\b", 4),
        (r"\bgeometry,5\b", 5),
        (r"\bdilation,6\b", 6),
        (r"\bscales\.7\b", 7),
        (r"\bquantization\.8\b", 8),
        (r"\bmagnitudes\.9\b", 9),
        (r"\bquanta10\b", 10),
        (r"loaded\.”\s*11\b", 11),
        (r"\bevents\.12\b", 12),
        (r"\bparticles\.13\b", 13),
        (r"\bparadox14\b", 14),
        (r"at it\?”15\b", 15),
        (r"\bfurther\.16\b", 16),
        (r"\bfunction\.17\b", 17),
        (r"\b1980-82\.18\b", 18),
        (r"\bUniverse,19\b", 19),
        (r"relativity,’20\b", 20),
        (r"\bthis\.21\b", 21),
        (r"\bencompassing it22\b", 22),
        (r"\bwave,23\b", 23),
        (r"\bfunction\.24\b", 24),
        (r"\bnature25\b", 25),
        (r"\bphotons\.26\b", 26),
        (r"\bequations27\b", 27),
        (r"\bexperiment\.28\b", 28),
        (r"\btime\.29\b", 29),
        (r"\btime\.30\b", 30),
        (r"\bfactors\.31\b", 31),
        (r"\bexperiment32\b", 32),
        (r"\bparticle\.33\b", 33),
        (r"\bThorndike\.34\b", 34),
        (r"\babsolute,35\b", 35),
        (r"\b1983\.36\b", 36),
        (r"simpler\.”\s*37\b", 37),
        (r"\bEddington38\b", 38),
        (r"\bStilwell39\b", 39),
        (r"\btheory\.40\b", 40),
        (r"\bgraviton\.41\b", 41),
        (r"\bforces42\b", 42),
        (r"\bDirac\.43\b", 43),
        (r"\bfields\.44\b", 44),
        (r"\btheory\.45\b", 45),
        (r"\bUniverse\.46\b", 46),
    ]
    for pat, fn_num in fn_replacements:
        b_idx = bib_ref(fn_num)
        def _repl(m: re.Match[str], b: str = b_idx) -> str:
            tok = m.group(0)
            cleaned = re.sub(r"\s*\d+$", "", tok)
            return f"{cleaned} [{b}]"
        text = re.sub(pat, _repl, text)

    # Crisp KaTeX inline math and copy corrections
    text = re.sub(r"\b2c2\b", r"$2c^2$", text)
    text = re.sub(r"\bv2\b", r"$v^2$", text)
    text = re.sub(r"\b10-10\s*m\b", r"$10^{-10}\\ \\mathrm{m}$", text)
    text = re.sub(r"\bC-60\b", r"$\\mathrm{C}_{60}$", text)
    text = re.sub(r"\s{2,}", " ", text).strip()
    text = text.replace(
        "differential geometry, [19] Einstein proposed",
        "differential geometry, Einstein proposed [19]",
    ).replace(
        "it can be visualise using",
        "it can be visualised using",
    )
    return text


def epq_build_synthesis_table() -> dict[str, Any]:
    """Structured comparative summary table of Relativity vs Quantum Mechanics."""
    return {
        "type": "table",
        "variant": "wrap",
        "caption": "Comparative summary of Special & General Relativity versus Quantum Mechanics across foundational axes examined in Sections 2–5.",
        "headers": [
            "Foundational Axis",
            "Special & General Relativity",
            "Quantum Mechanics",
            "Unification Direction",
        ],
        "rows": [
            [
                "Primary Regime",
                "High velocities ($v \\sim c$) and massive astronomical scales",
                "Atomic and subatomic scales ($\\lambda \\approx 10^{-10}\\ \\mathrm{m}$)",
                "Relativistic field excitations across all scales",
            ],
            [
                "Locality",
                "Strictly local; no causal signal exceeds $c$",
                "Non-local entanglement; Bell inequality violated (Aspect 1980–82)",
                "Microcausality in Quantum Field Theory",
            ],
            [
                "Determinism",
                "Deterministic evolution along relativistic worldlines",
                "Probabilistic wave functions ($|\\psi|^2$) & Heisenberg uncertainty",
                "Probabilistic amplitudes over relativistic fields",
            ],
            [
                "Spacetime & Time",
                "Malleable 4D curved spacetime; Lorentz factor $\\gamma$",
                "Absolute background time; discrete quantum transitions",
                "Page–Wootters relational time & emergent spacetime",
            ],
            [
                "Gravitation",
                "Geometric curvature of 4D spacetime",
                "Hypothetical spin-2 mediator (graviton) without renormalisable quantum formulation",
                "Loop Quantum Gravity & 11D String / M-Theory",
            ],
        ],
    }


def parse_epq_work(
    slug: str,
    pdf_path: Path,
    meta_override: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Parse 2022 Relativity vs Quantum Mechanics manuscript with cover figure, KaTeX Lorentz math, and bibliography."""
    with tempfile.TemporaryDirectory() as tmpdir:
        raw_doc = run_swift_extractor(pdf_path, tmpdir, "cover")
        pages = raw_doc["pages"]
        for page in pages:
            page_h = page["height"]
            filtered = apply_page_annotations(page)
            page["cleanLines"] = [
                l for l in filtered
                if l["text"].strip() != "\ufffc"
                and not is_page_number_line(l, page["width"], page_h)
            ]

        assets_out_dir = ASSETS_WORKS_DIR / slug
        if assets_out_dir.exists():
            for old_fig in assets_out_dir.glob("fig-*.png"):
                old_fig.unlink()

        figures_by_id: dict[str, dict[str, Any]] = {}
        page1 = pages[0]
        p1_render = page1.get("renderedImagePath")
        if p1_render and Path(p1_render).exists():
            page1_img = Image.open(p1_render)
            out_path = assets_out_dir / "fig-1.png"
            crop_w, crop_h = crop_and_trim_figure(
                page1_img,
                60.0,
                200.0,
                535.0,
                530.0,
                page1["width"],
                page1["height"],
                out_path,
            )
            figures_by_id["1"] = {
                "type": "figure",
                "id": "fig-1",
                "number": "1",
                "label": "Figure 1",
                "caption": "Visualisation of four-dimensional spacetime curvature and geometric throat topology bridging relativistic gravitation and quantum structure.",
                "src": f"./assets/works/{slug}/fig-1.png",
                "width": crop_w,
                "height": crop_h,
                "page": 1,
            }

    references = epq_parse_bibliography(pages)

    eq1_block = {
        "type": "equation",
        "number": "1",
        "label": "Equation (1) — Lorentz Factor",
        "latex": r"\gamma = \frac{1}{\sqrt{1 - \frac{v^2}{c^2}}}",
        "caption": "Lorentz factor $\\gamma$ governing relativistic time dilation and length contraction for relative velocity $v$ and vacuum light speed $c$.",
    }
    eq2_block = {
        "type": "equation",
        "number": "2",
        "label": "Equation (2) — Low-Velocity Binomial Approximation",
        "latex": r"\gamma \approx 1 + \frac{v^2}{2c^2}",
        "caption": "First-order binomial expansion of the Lorentz factor for $v \\ll c$, showing why relativistic corrections remain negligible at everyday speeds.",
    }
    epigraph_block = {
        "type": "callout",
        "label": "Epigraph — Max Planck",
        "text": "“When you change the way you look at things, the things you look at change.” — Max Planck",
    }

    sections: list[dict[str, Any]] = []
    current_section: dict[str, Any] | None = None
    para_lines: list[dict[str, Any]] = []
    list_items: list[str] = []
    eq1_placed = False
    eq2_placed = False
    ford_quote_placed = False
    einstein_quote_placed = False

    def ensure_sec(sec_id: str, number: str, title_txt: str, level: int = 2) -> dict[str, Any]:
        sec = {
            "id": sec_id,
            "number": number,
            "title": title_txt,
            "level": level,
            "blocks": [],
        }
        sections.append(sec)
        return sec

    def flush_list() -> None:
        nonlocal list_items
        if not list_items or current_section is None:
            list_items = []
            return
        current_section["blocks"].append({
            "type": "list",
            "ordered": False,
            "items": [{"text": epq_format_inline_citations_and_math(it)} for it in list_items],
        })
        list_items = []

    def flush_para() -> None:
        nonlocal para_lines
        if not para_lines or current_section is None:
            para_lines = []
            return
        joined = dehyphenate_and_join([item["text"] for item in para_lines])
        joined = epq_format_inline_citations_and_math(joined)
        if joined:
            blocks = current_section["blocks"]
            if (
                blocks
                and blocks[-1]["type"] == "paragraph"
                and not re.search(r"[.!?:”\"']$", blocks[-1]["text"].rstrip())
                and re.match(r"^[a-z0-9($\[]", joined)
            ):
                prev_txt = blocks[-1]["text"].rstrip()
                if prev_txt.endswith("-"):
                    blocks[-1]["text"] = prev_txt[:-1] + joined
                else:
                    blocks[-1]["text"] = prev_txt + " " + joined
            else:
                blocks.append({"type": "paragraph", "text": joined})
        para_lines = []

    # Process main body (Pages 5–26) and Evaluation (Pages 30–31, renumbered to Section 7)
    body_page_indices = list(range(4, 26)) + [29, 30]
    for pidx in body_page_indices:
        page = pages[pidx]
        pnum = page["pageNumber"]
        raw_lines = [
            l for l in page["cleanLines"]
            if 78.0 <= l["yTop"] <= 775.0
        ]
        # Exclude footnotes at bottom of pages 5–26
        filtered_lines = [
            l for l in raw_lines
            if not (5 <= pnum <= 26 and l["h"] < 15.0 and l["yTop"] >= 680.0)
        ]
        merged_lines = epq_merge_baseline_lines(filtered_lines)

        for l in merged_lines:
            txt = l["text"].strip()
            y = l["yTop"]
            h = l["h"]
            x = l["x"]
            if not txt:
                continue

            # Replace broken Word equations on Pages 9 and 10
            if pnum == 9 and 605.0 <= y <= 670.0:
                flush_list()
                flush_para()
                if not eq1_placed and current_section is not None:
                    current_section["blocks"].append(eq1_block)
                    eq1_placed = True
                continue
            if pnum == 10 and 112.0 <= y <= 160.0:
                flush_list()
                flush_para()
                if not eq2_placed and current_section is not None:
                    current_section["blocks"].append(eq2_block)
                    eq2_placed = True
                continue

            # Centered quotations (Page 13 Joseph Ford, Page 21 Albert Einstein)
            if pnum == 13 and 188.0 <= y <= 220.0:
                flush_list()
                flush_para()
                if not ford_quote_placed and current_section is not None:
                    q_txt = epq_format_inline_citations_and_math(
                        "“God is playing dice with the Universe, but they’re loaded dice. And the main objective of physics now is to find out by what rules were they loaded.”11"
                    )
                    current_section["blocks"].append({
                        "type": "callout",
                        "label": "Quotation — Joseph Ford",
                        "text": q_txt,
                    })
                    ford_quote_placed = True
                continue
            if pnum == 21 and 400.0 <= y <= 425.0:
                flush_list()
                flush_para()
                if not einstein_quote_placed and current_section is not None:
                    q_txt = epq_format_inline_citations_and_math(
                        "“Everything should be made as simple as possible, but no simpler.”37"
                    )
                    current_section["blocks"].append({
                        "type": "callout",
                        "label": "Quotation — Albert Einstein",
                        "text": q_txt,
                    })
                    einstein_quote_placed = True
                continue

            # Major section headings
            m_maj = EPQ_MAJOR_HEADING_RE.match(txt)
            if h >= 23.0 and m_maj:
                flush_list()
                flush_para()
                raw_num = m_maj.group(1)
                sec_num = "7" if raw_num == "8" else raw_num
                sec_title = clean_inline_artifacts(m_maj.group(2).strip())
                current_section = ensure_sec(
                    f"sec-{sec_num}-{slug_to_id(sec_title)}",
                    sec_num,
                    sec_title,
                    level=2,
                )
                if sec_num == "1":
                    current_section["blocks"].append(epigraph_block)
                continue

            # Subsection headings
            m_sub = EPQ_SUB_HEADING_RE.match(txt)
            if 19.0 <= h < 23.0 and m_sub:
                flush_list()
                flush_para()
                sub_num = m_sub.group(1)
                sub_title = clean_inline_artifacts(m_sub.group(2).strip())
                if sub_title.lower() == "research review":
                    sub_title = "Literature & Source Review"
                current_section = ensure_sec(
                    f"sec-{slug_to_id(sub_num)}-{slug_to_id(sub_title)}",
                    sub_num,
                    sub_title,
                    level=3,
                )
                continue

            # Hyphen bulleted lists (Pages 6 & 9)
            if x >= 95.0 and txt.startswith("- "):
                flush_para()
                list_items.append(txt[2:].strip())
                continue
            elif list_items:
                flush_list()

            # Clean residual student-ish acronym references in prose
            txt = re.sub(r"\bthis EPQ\b", "this study", txt)
            txt = re.sub(r"\bmy EPQ\b", "this study", txt)
            txt = re.sub(r"\bthe EPQ\b", "this study", txt)
            txt = re.sub(r"\bEPQ\b", "study", txt)

            if para_lines:
                prev = para_lines[-1]
                same_page = prev["_page"] == pnum
                v_gap = (y - (prev["yTop"] + prev["h"])) if same_page else 0.0
                if not same_page or v_gap > 8.0:
                    flush_para()
            para_lines.append({"text": txt, "x": x, "yTop": y, "h": h, "_page": pnum})

        flush_list()
        flush_para()

    # Insert Figure 1 in 2.1 and comparative synthesis Table in 6.2
    placed_fig1 = False
    placed_table = False
    for sec in sections:
        new_blocks: list[dict[str, Any]] = []
        for blk in sec["blocks"]:
            if (
                sec["id"].startswith("sec-6-2")
                and not placed_table
                and blk.get("type") == "paragraph"
                and blk["text"].startswith("Overall, it is irrational")
            ):
                new_blocks.append(epq_build_synthesis_table())
                placed_table = True
            new_blocks.append(blk)
            if (
                sec["id"].startswith("sec-2-1")
                and not placed_fig1
                and "1" in figures_by_id
                and blk.get("type") == "paragraph"
                and "how the fabric works." in blk["text"]
            ):
                new_blocks.append(figures_by_id["1"])
                placed_fig1 = True
        sec["blocks"] = new_blocks

    # Metadata overrides
    title = meta_override.get(
        "title",
        "Are the Theories of Relativity Compatible with the Theory of Quantum Mechanics?",
    )
    authors = meta_override.get("authors", ["Aaditya Deshmukh"])
    venue = meta_override.get("venue", "")
    supervisors = meta_override.get("supervisors", "")
    year = normalize_year_only(meta_override.get("year") or "2022", "2022")
    date_str = normalize_year_only(meta_override.get("date") or year, year)
    abstract_katex = meta_override.get("abstract", "")
    abstract_plain = meta_override.get("abstractPlain") or abstract_katex
    category_str = meta_override.get("category", "Theoretical Physics")
    sublabel_str = meta_override.get("sublabel", "Relativity & Quantum Foundations")
    placard_label_str = (
        "Theoretical Physics — Spacetime & Quanta"
        if slug == "epq"
        else meta_override.get("placardLabel", "Theoretical Physics — Spacetime & Quanta")
    )
    short_title_str = (
        "Relativity & Quantum Compatibility"
        if slug == "epq"
        else meta_override.get("shortTitle", title)
    )
    abstract_label_str = (
        "Abstract"
        if slug == "epq"
        else meta_override.get("abstractLabel", "Abstract")
    )
    tags = meta_override.get("tags", [
        "General Relativity",
        "Quantum Mechanics",
        "Bell's Inequality",
        "Spacetime",
        "Quantum Field Theory",
        "String Theory",
    ])
    metrics = meta_override.get("metrics", [])

    total_words = len(abstract_katex.split())
    for sec in sections:
        for blk in sec["blocks"]:
            btype = blk.get("type")
            if btype == "paragraph":
                total_words += len(blk.get("text", "").split())
            elif btype == "list":
                for it in blk.get("items", []):
                    total_words += len(it.get("text", "").split())
            elif btype == "callout":
                total_words += len(blk.get("text", "").split())
            elif btype == "figure":
                total_words += len(blk.get("caption", "").split())
            elif btype == "table":
                total_words += len(blk.get("caption", "").split())
                for row in blk.get("rows", []):
                    total_words += sum(len(str(c).split()) for c in row)
    reading_mins = max(1, round(total_words / 210))

    toc: list[dict[str, Any]] = [{"id": "section-abstract", "number": "", "title": "Abstract", "level": 2}]
    for sec in sections:
        if sec["id"].startswith("sec-7-"):
            continue
        toc.append({
            "id": sec["id"],
            "number": sec["number"],
            "title": sec["title"],
            "level": sec["level"],
        })
    for sec in sections:
        if sec["id"].startswith("sec-7-"):
            toc.append({
                "id": sec["id"],
                "number": sec["number"],
                "title": sec["title"],
                "level": sec["level"],
            })
    if references:
        toc.append({"id": "section-references", "number": "8", "title": "References", "level": 2})

    figures_ordered = [figures_by_id[k] for k in ("1",) if k in figures_by_id]

    article_doc: dict[str, Any] = {
        "slug": slug,
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": supervisors,
        "category": category_str,
        "sublabel": sublabel_str,
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "wordCount": total_words,
        "tags": tags,
        "metrics": metrics,
        "abstract": abstract_katex,
        "referencesSectionNumber": "8",
        "toc": toc,
        "sections": sections,
        "acknowledgements": [],
        "references": references,
        "figures": figures_ordered,
    }
    if placard_label_str:
        article_doc["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        article_doc["featured"] = bool(meta_override["featured"])

    summary_snippet = meta_override.get("summary") or (
        abstract_plain.split(". ")[0] + "." if ". " in abstract_plain else abstract_plain[:220]
    )

    content_entry_patch: dict[str, Any] = {
        "slug": slug,
        "format": "article",
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "category": category_str,
        "sublabel": sublabel_str,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": supervisors,
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "tags": tags,
        "abstract": abstract_plain,
        "summary": summary_snippet,
        "hasFullArticle": True,
        "previewOnly": False,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": "",
    }
    if placard_label_str:
        content_entry_patch["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        content_entry_patch["featured"] = bool(meta_override["featured"])
    if meta_override.get("sortDate"):
        content_entry_patch["sortDate"] = str(meta_override["sortDate"])
    if meta_override.get("motif"):
        content_entry_patch["motif"] = str(meta_override["motif"])

    return article_doc, content_entry_patch


TMMS_MAJOR_HEADING_RE = re.compile(r"^([1-9])\.\s+([A-Z].+)$")
TMMS_SUB_HEADING_RE = re.compile(r"^([1-9]\.[1-9])\s+([A-Z].+)$")
TMMS_ROMAN_REF_RE = re.compile(r"^(x|ix|viii|vii|vi|iv|v|iii|ii|i)\.\s*(.+)$", re.I)


def clean_tmms_inline_math(text: str) -> str:
    """Normalise Cambria-Math and PDFKit inline symbol artifacts into crisp KaTeX $...$ expressions."""
    urls: list[str] = []

    def mask_url(m: re.Match[str]) -> str:
        urls.append(m.group(0))
        return f"__URL_{len(urls) - 1}__"

    text = re.sub(r"https?://\S+", mask_url, text)

    exact_replacements = [
        ("FIGURE ", "Figure "),
        ("TABLE ", "Table "),
        ("modes)1 ", "modes) [9] "),
        ("modes)1", "modes) [9]"),
        ("‘a. ’", "‘a.’"),
        ("‘A. ’", "‘A.’"),
        ("finetuned", "fine-tuned"),
        ("fibrecoupled", "fibre-coupled"),
        ("leastsquare", "least-square"),
        ("Python 𝑡𝑚𝑚 package", "Python `tmm` package"),
        ("FWHM = 18.5 ± 0.5𝑛𝑚", r"$\mathrm{FWHM} = 18.5 \pm 0.5\ \mathrm{nm}$"),
        ("FWHM = 8.0 ± 1.5𝑛𝑚", r"$\mathrm{FWHM} = 8.0 \pm 1.5\ \mathrm{nm}$"),
        ("Q-factor = 28 ± 1", r"$Q\text{-factor} = 28 \pm 1$"),
        ("Q-factor = 80 ± 20", r"$Q\text{-factor} = 80 \pm 20$"),
        ("18.5 ± 0.5𝑛𝑚", r"$18.5 \pm 0.5\ \mathrm{nm}$"),
        ("8.0 ± 1.5𝑛𝑚", r"$8.0 \pm 1.5\ \mathrm{nm}$"),
        ("3.2 ± 0.3𝜇𝑚", r"$3.2 \pm 0.3\ \mu\mathrm{m}$"),
        ("4.2 ± 0.5𝜇𝑚", r"$4.2 \pm 0.5\ \mu\mathrm{m}$"),
        ("3𝜇𝑚-diameter", r"$3\ \mu\mathrm{m}$-diameter"),
        ("3𝜇𝑚", r"$3\ \mu\mathrm{m}$"),
        ("3μm", r"$3\ \mu\mathrm{m}$"),
        ("1𝜇𝑚", r"$1\ \mu\mathrm{m}$"),
        ("405𝑛𝑚", r"$405\ \mathrm{nm}$"),
        ("405nm", r"$405\ \mathrm{nm}$"),
        ("660𝑛𝑚", r"$660\ \mathrm{nm}$"),
        ("520nm", r"$520\ \mathrm{nm}$"),
        ("𝑇𝑖𝑂2", r"$\mathrm{TiO}_2$"),
        ("TiO2", r"$\mathrm{TiO}_2$"),
        ("𝑆𝑖𝑂2", r"$\mathrm{SiO}_2$"),
        ("SiO2", r"$\mathrm{SiO}_2$"),
        ("CsPbBr3", r"$\mathrm{CsPbBr}_3$"),
        ("𝜆0", r"$\lambda_0$"),
        ("indices 𝑛, and thicknesses 𝑑.", r"indices $n$, and thicknesses $d$."),
        ("𝑑𝑠 = 2μm", r"$d_s = 2\ \mu\mathrm{m}$"),
        ("𝐿 = 3μm", r"$L = 3\ \mu\mathrm{m}$"),
        ("qth mode", r"$q^{\mathrm{th}}$ mode"),
        ("𝜆𝑞", r"$\lambda_q$"),
    ]
    for old, new in exact_replacements:
        text = text.replace(old, new)

    text = clean_inline_artifacts(text)
    for idx, url in enumerate(urls):
        text = text.replace(f"__URL_{idx}__", url)
    return text


def tmms_crop_figures(pages: list[dict[str, Any]], slug: str) -> dict[str, dict[str, Any]]:
    """Crop all 9 high-DPI figures from the DBR cavity manuscript."""
    assets_out_dir = ASSETS_WORKS_DIR / slug
    assets_out_dir.mkdir(parents=True, exist_ok=True)
    for old_fig in assets_out_dir.glob("fig-*.png"):
        old_fig.unlink()

    pages_by_num = {p["pageNumber"]: p for p in pages}
    specs = [
        {
            "key": "1",
            "page": 2,
            "crop": (310.0, 54.0, 540.0, 195.8),
            "label": "Figure 1",
            "caption": "Schematic of the DBR structure and cavity system. (Left) Alternating high and low refractive index layers atop a $\\mathrm{SiO}_2$ glass substrate. (Right) Example schematic showing an 8-layer-pair DBR cavity formed by two such mirrors separated by a central cavity containing microspheres and emitters. Here layer 1 is $\\mathrm{TiO}_2$, layer 2 is $\\mathrm{SiO}_2$, $d_s = 2\\ \\mu\\mathrm{m}$, and $L = 3\\ \\mu\\mathrm{m}$.",
        },
        {
            "key": "2",
            "page": 2,
            "crop": (310.0, 493.0, 540.0, 645.8),
            "label": "Figure 2",
            "caption": "Optical and detection setup. Schematic showing the arrangement of components used for excitation and emission data collection.",
        },
        {
            "key": "3.1",
            "page": 3,
            "crop": (54.0, 280.0, 284.0, 402.2),
            "label": "Figure 3.1",
            "caption": "Overlaid simulated and experimental transmission spectrum for a 10.5-layer-pair, $3\\ \\mu\\mathrm{m}$ width DBR cavity.",
        },
        {
            "key": "3.2",
            "page": 3,
            "crop": (55.0, 448.0, 285.0, 568.8),
            "label": "Figure 3.2",
            "caption": "Overlaid simulated and experimental transmission spectrum for an 11-layer-pair, $3\\ \\mu\\mathrm{m}$ width DBR cavity.",
        },
        {
            "key": "4",
            "page": 3,
            "crop": (312.0, 54.0, 538.0, 194.6),
            "label": "Figure 4",
            "caption": "Simulated transmission spectrum of an 8-layer-pair $\\mathrm{TiO}_2/\\mathrm{SiO}_2$ DBR mirror overlaid with manufacturer-provided data for FD1B mirrors from Thorlabs [4]. This simulation provided the best agreement from the fitting algorithm.",
        },
        {
            "key": "5",
            "page": 3,
            "crop": (310.0, 592.0, 540.0, 708.2),
            "label": "Figure 5",
            "caption": "Normalised emission spectrum of perovskite quantum dot emitters deposited directly onto a single DBR mirror with the mirror facing the objective lens. A single broad, Lorentzian, smooth peak is observed around $520\\ \\mathrm{nm}$.",
        },
        {
            "key": "6",
            "page": 4,
            "crop": (55.0, 54.0, 285.0, 169.8),
            "label": "Figure 6",
            "caption": "Normalised emission spectrum of broadband white light transmitted through a $3\\ \\mu\\mathrm{m}$ DBR cavity. Multiple sharp peaks are observed.",
        },
        {
            "key": "7",
            "page": 4,
            "crop": (310.0, 267.0, 540.0, 398.5),
            "label": "Figure 7",
            "caption": "Intrinsic absorption spectra of chlorophyll A as a function of wavelength, showing characteristic peaks around $405\\ \\mathrm{nm}$ and $660\\ \\mathrm{nm}$. The emitters used in this experiment are of type ‘A.’ (Data taken from [8]).",
        },
        {
            "key": "8",
            "page": 4,
            "crop": (310.0, 456.0, 540.0, 578.8),
            "label": "Figure 8",
            "caption": "Emission spectra of chlorophyll and quantum dot emitters measured under identical conditions in a $3\\ \\mu\\mathrm{m}$ DBR cavity consisting of 2 FD1B mirrors. Emitters were excited using a $405\\ \\mathrm{nm}$ CW laser.",
        },
    ]

    figures: dict[str, dict[str, Any]] = {}
    for sp in specs:
        page = pages_by_num.get(sp["page"])
        if not page:
            continue
        render_path = page.get("renderedImagePath")
        if not render_path or not Path(render_path).exists():
            continue
        page_img = Image.open(render_path)
        x0, y0, x1, y1 = sp["crop"]
        fig_norm = fig_id_to_slug(sp["key"])
        out_name = f"fig-{fig_norm}.png"
        out_path = assets_out_dir / out_name
        w, h = crop_and_trim_figure(page_img, x0, y0, x1, y1, page["width"], page["height"], out_path)
        figures[sp["key"]] = {
            "type": "figure",
            "id": f"fig-{fig_norm}",
            "number": sp["key"],
            "label": sp["label"],
            "caption": sp["caption"],
            "src": f"./assets/works/{slug}/{out_name}",
            "width": w,
            "height": h,
            "page": sp["page"],
        }
    return figures


def tmms_build_table1() -> dict[str, Any]:
    return {
        "type": "table",
        "variant": "compact",
        "caption": "Table 1: Resonant mode characteristics of broadband white light in a $3\\ \\mu\\mathrm{m}$ DBR cavity. For each observed peak, central wavelength, FWHM, and quality $Q$-factor is given.",
        "headers": ["", "Peak 1", "Peak 2", "Peak 3", "Peak 4", "Peak 5", "Peak 6"],
        "rows": [
            ["Position (nm)", "501 ± 1", "595 ± 1", "619 ± 1", "656 ± 1", "693 ± 2", "745 ± 1"],
            ["FWHM (nm)", "11.9 ± 1.2", "4.0 ± 0.6", "3.1 ± 0.6", "3.8 ± 0.6", "7.4 ± 0.9", "4.8 ± 0.5"],
            ["$Q$-factor", "42 ± 5", "150 ± 20", "200 ± 30", "170 ± 20", "20 ± 7", "150 ± 20"],
        ],
    }


def tmms_build_table2() -> dict[str, Any]:
    return {
        "type": "table",
        "variant": "compact",
        "caption": "Table 2: Resonant mode characteristics of quantum dot emitters placed in a $3\\ \\mu\\mathrm{m}$ DBR cavity. Emitters were excited using a $405\\ \\mathrm{nm}$ CW laser. For each observed peak, central wavelength, FWHM, and quality $Q$-factor is given.",
        "headers": ["", "Peak 1", "Peak 2", "Peak 3", "Peak 4", "Peak 5"],
        "rows": [
            ["Position (nm)", "505 ± 1", "525 ± 1", "565 ± 1", "602 ± 1", "649 ± 2"],
            ["FWHM (nm)", "10.7 ± 0.5", "11.2 ± 0.6", "4.6 ± 0.8", "8.0 ± 0.9", "6.9 ± 0.9"],
            ["$Q$-factor", "47 ± 4", "40 ± 2", "125 ± 20", "76 ± 5", "94 ± 7"],
        ],
    }


def tmms_build_code_blocks(pages_7_to_19: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Reconstruct the 5 Python simulation & spectral analysis scripts from Pages 7–19."""
    script_specs = [
        ("Optical Transmission Simulation of a Fabry–Pérot Cavity with DBR Mirrors", "Python · TMM Cavity Transmission Simulation"),
        ("Visualization of Experimental Transmission Spectra", "Python · Experimental Spectral Visualisation"),
        ("Reflectivity Calculation from Transmission Data", "Python · Reflectivity Extraction (R = 1 − T)"),
        ("Spectral Peak Characterization: FWHM and Q-Factor Estimation", "Python · Peak FWHM & Q-Factor Estimation"),
        ("Least Squares Optimization of Cavity Thickness for Resonance Matching", "Python · Least-Squares Cavity Thickness Fit"),
    ]
    scripts: list[list[str]] = []
    cur_lines: list[str] | None = None
    in_header_banner = False

    def match_script_title(text: str) -> str | None:
        low = text.lower()
        for prefix, label in script_specs:
            if prefix.lower()[:28] in low:
                return label
        return None

    for page in pages_7_to_19:
        plines = sorted(page["cleanLines"], key=lambda item: (item["yTop"], item["x"]))
        merged: list[dict[str, Any]] = []
        for l in plines:
            t = l["text"].rstrip()
            if not t.strip():
                continue
            if l["yTop"] < 115.0 and (t.strip().startswith("10. APPENDICES") or t.strip().startswith("10.1 Python Code")):
                continue
            if merged and abs(l["yTop"] - merged[-1]["yTop"]) <= 3.0:
                merged[-1]["text"] = merged[-1]["text"] + t.lstrip()
                merged[-1]["right"] = max(merged[-1]["right"], l["x"] + l["w"])
            else:
                merged.append({"text": t, "x": l["x"], "right": l["x"] + l["w"], "yTop": l["yTop"], "h": l["h"]})

        prev_y: float | None = None
        prev_right: float = 0.0
        for item in merged:
            txt = item["text"].strip()
            if not txt:
                continue
            if txt.startswith("###") and len(txt) > 6:
                cur_lines = []
                scripts.append(cur_lines)
                in_header_banner = True
                prev_y = item["yTop"]
                prev_right = item["right"]

            if cur_lines is None:
                cur_lines = []
                scripts.append(cur_lines)

            if prev_y is not None and (item["yTop"] - prev_y) > 22.0 and not in_header_banner:
                cur_lines.append("")

            indent_levels = max(0, round((item["x"] - 72.0) / 25.0))
            indent = "    " * indent_levels

            # Rejoin Word-wrapped continuations cleanly
            if cur_lines:
                prev_line = cur_lines[-1]
                prev_s = prev_line.strip()
                gap_prev = (item["yTop"] - prev_y) if prev_y is not None else 99.0
                # Join wrapped banner headers (e.g. "### ... DBR" + "Mirrors ###")
                if prev_s.startswith("###") and not prev_s.endswith("###") and txt.endswith("###"):
                    cur_lines[-1] = prev_line.rstrip() + " " + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                if prev_s == "#" and txt.startswith("==="):
                    cur_lines[-1] = prev_line.rstrip() + " " + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                if prev_s.startswith("# ======") and txt == "=======":
                    cur_lines[-1] = prev_line.rstrip() + txt
                    in_header_banner = False
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                # Join wrapped comment prose lines (only when previous comment line reached the right margin)
                is_wrapped_comment = (
                    prev_s.startswith("#")
                    and not prev_s.startswith(("# ===", "# ---", "###"))
                    and (prev_right >= 445.0 or prev_s.endswith("least squares"))
                    and not txt.startswith("#")
                    and not re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*[+]?=", txt)
                    and gap_prev < 16.0
                )
                if is_wrapped_comment:
                    joiner = "" if prev_s.endswith("-") else " "
                    cur_lines[-1] = prev_line.rstrip() + joiner + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                # Join trailing inline comment wrap (e.g. "# Total number of DBR pairs (can include" + "half-pair)")
                if (
                    "#" in prev_s
                    and not prev_s.startswith("#")
                    and indent_levels == 0
                    and gap_prev < 16.0
                    and txt in ("semi-infinite, nm)", "cavity material)", "half-pair)", "pairs", "pair?", "(optional)")
                ):
                    cur_lines[-1] = prev_line.rstrip() + " " + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                # Join wrapped RHS after "=" or "1 -"
                if prev_s.endswith((" =", " -")) and not txt.startswith("#") and gap_prev < 16.0:
                    cur_lines[-1] = prev_line.rstrip() + " " + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue
                # Join wrapped string/f-string/argument fragments at x=72
                if (
                    indent_levels == 0
                    and gap_prev < 16.0
                    and (prev_right >= 435.0 or prev_s.endswith(("(", "'", '"', ",", "/")))
                    and not txt.startswith(("#", "import ", "from ", "def ", "for ", "if ", "return ", "plt.", "np."))
                    and not re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*[+]?=", txt)
                    and not prev_s.endswith((")", '"""', "]", "nm", "1.0", "8", "2e6"))
                    and not prev_s.startswith("#")
                ):
                    joiner = "" if prev_s.endswith(("(", "'", '"', "/")) else " "
                    cur_lines[-1] = prev_line.rstrip() + joiner + txt
                    prev_y = item["yTop"]
                    prev_right = item["right"]
                    continue

            if item["x"] > 125.0 and indent_levels >= 2 and cur_lines and cur_lines[-1].strip().startswith(("plt.", "f'", "color='")):
                # Function call argument continuation
                cur_lines.append(("    " * 1 if cur_lines[-1].startswith("plt.") else indent) + txt)
            else:
                cur_lines.append(f"{indent}{txt}")
            if txt.startswith("# ===") and txt.endswith("==="):
                in_header_banner = False
            prev_y = item["yTop"]
            prev_right = item["right"]

    blocks: list[dict[str, Any]] = []
    for idx, slines in enumerate(scripts):
        while slines and not slines[-1].strip():
            slines.pop()
        joined = "\n".join(slines)
        # Clean stray double blank lines
        joined = re.sub(r"\n{3,}", "\n\n", joined)
        lbl = match_script_title(joined) or f"Python · Simulation & Analysis Script {idx + 1}"
        blocks.append({
            "type": "code",
            "language": "python",
            "label": lbl,
            "code": joined,
        })
    return blocks


def tmms_build_appendix_b() -> dict[str, Any]:
    """Structured optical bench & Class 3R laser laboratory risk assessment (Page 20)."""
    return {
        "type": "table",
        "variant": "wrap",
        "caption": "Optical cavity and Class 3R laser laboratory risk assessment.",
        "headers": [
            "Potential Hazard",
            "People at Risk",
            "Existing Measures",
            "Likelihood",
            "Severity",
            "Residual Risk",
            "Further Action",
        ],
        "rows": [
            [
                "Class 3R laser, accidental eye risks",
                "All within room",
                "Laser interlock, warning to not look into beam and to remove watches, use safety goggles if beam is exposed",
                "Low",
                "Medium",
                "Low",
                "None",
            ],
            [
                "Low ambient lighting exacerbates day-to-day risks of lab working",
                "All within room",
                "Corridors have separate lighting, with regular breaks advised during experiment, general tidiness is recommended to minimise accidental risks",
                "High",
                "Low",
                "Low",
                "None",
            ],
            [
                "High-voltage supply, risk of electrocution",
                "Anyone using power supply",
                "Minimal access to front-end of power supply, with coverings and marked warnings where necessary",
                "Low",
                "Low",
                "Low",
                "None",
            ],
            [
                "Careless use of optical pins can damage eyes",
                "Anyone using equipment",
                "Optical pins are stored away safely out of range when not in use. Care is to be taken when working with them maintaining a safe distance from eyes",
                "Medium",
                "Medium",
                "Low",
                "None",
            ],
        ],
    }


def tmms_build_appendix_c() -> dict[str, Any]:
    """Structured excitation laser registration specifications (Page 21)."""
    return {
        "type": "table",
        "variant": "compact",
        "caption": "Excitation laser optical and safety specifications (Thorlabs CPS450, Room 042.3).",
        "headers": ["Parameter", "Specification"],
        "rows": [
            ["Make & Model", "Thorlabs CPS450"],
            ["Wavelength", "450 nm"],
            ["Maximum Output Power", "4.5 mW"],
            ["Operation Mode", "Continuous Wave (CW)"],
            ["Beam Diameter", "Elliptical, 3.2 mm × 1.0 mm"],
            ["Beam Divergence", "1.5 mrad"],
            ["Laser Classification", "Class 3R"],
            ["MPE (Eye)", "$1 \\times 10^{-2}\\ \\mathrm{J\\,cm^{-2}}$"],
            ["MPE (Skin)", "$2 \\times 10^{-2}\\ \\mathrm{J\\,cm^{-2}}$"],
            ["Nominal Ocular Hazard Distance", "32.8 ft"],
        ],
    }


def parse_tmms_dbr_work(
    slug: str,
    pdf_path: Path,
    meta_override: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Parse DBR cavity transfer-matrix manuscript with 9 figures, KaTeX equations, tables & code."""
    with tempfile.TemporaryDirectory() as tmpdir:
        raw_doc = run_swift_extractor(pdf_path, tmpdir, "figures")
        pages = raw_doc["pages"]
        for page in pages:
            page_h = page["height"]
            filtered = apply_page_annotations(page)
            page["cleanLines"] = [
                l for l in filtered
                if l["yTop"] >= 52.0 and l["yTop"] <= page_h - 58.0
                and l["text"].strip() != "\ufffc"
                and not is_page_number_line(l, page["width"], page_h)
            ]
            page["twoCol"] = detect_page_columns(page["cleanLines"], page["width"], page_h)

        figures_by_id = tmms_crop_figures(pages, slug)

    eq1_block = {
        "type": "equation",
        "number": "1",
        "label": "Equation (1) · Quarter-Wave Optical Thickness Condition",
        "latex": r"n_{\mathrm{high}}\, d_{\mathrm{high}} = n_{\mathrm{low}}\, d_{\mathrm{low}} = \frac{\lambda_0}{4}",
        "caption": "Quarter-wave optical thickness condition for target central wavelength $\\lambda_0$, layer refractive indices $n$, and physical layer thicknesses $d$.",
    }
    eq2_block = {
        "type": "equation",
        "number": "2",
        "label": "Equation (2) · Analytical Cavity Length Estimator",
        "latex": r"L = \left\langle \frac{1}{2}\,\frac{\lambda_q \lambda_{q-1}}{\lambda_q - \lambda_{q-1}} \right\rangle",
        "caption": "Analytical cavity length $L$ estimated from adjacent resonant mode wavelengths $\\lambda_q$ and $\\lambda_{q-1}$ [9].",
    }
    table1_block = tmms_build_table1()
    table2_block = tmms_build_table2()

    suppression_boxes = [
        # (page, col, y0, y1)
        (2, "left", 332, 360),    # Eq (1)
        (2, "right", 54, 290),    # Fig 1 + caption
        (2, "right", 493, 682),   # Fig 2 + caption
        (3, "left", 280, 606),    # Fig 3.1 & 3.2 + captions
        (3, "right", 54, 254),    # Fig 4 + caption
        (3, "right", 592, 770),   # Fig 5 + caption
        (4, "left", 54, 206),     # Fig 6 + caption
        (4, "left", 376, 534),    # Table 1 + cells
        (4, "right", 267, 628),   # Fig 7 & 8 + captions
        (5, "left", 386, 565),    # Table 2 + cells
        (5, "left", 755, 788),    # Footnote Eq (2)
        (5, "right", 755, 788),   # Footnote text
    ]

    def in_box(pnum: int, col: str, y: float, box: tuple[int, str, float, float]) -> bool:
        return pnum == box[0] and col == box[1] and (box[2] - 2.0 <= y <= box[3] + 2.0)

    ordered_items: list[dict[str, Any]] = []
    references_lines: list[dict[str, Any]] = []
    in_references = False

    for page in pages[:6]:
        pnum = page["pageNumber"]
        page_w = page["width"]
        two_col = page["twoCol"]
        p1_start_y = 0.0
        if pnum == 1:
            for l in page["cleanLines"]:
                if "1. INTRODUCTION" in l["text"]:
                    p1_start_y = l["yTop"] - 2.0
                    break

        page_lines: list[dict[str, Any]] = []
        for l in page["cleanLines"]:
            if pnum == 1 and l["yTop"] < p1_start_y:
                continue
            col = assign_column(l, page_w, two_col)
            col_rank = 0 if col == "full" else (1 if col == "left" else 2)
            lc = dict(l)
            lc["_page"] = pnum
            lc["_col"] = col
            lc["_colRank"] = col_rank
            page_lines.append(lc)

        page_lines.sort(key=lambda item: (item["_colRank"], item["yTop"], item["x"]))

        # Merge tiny same-y fragments like "‘a." + "’"
        merged_page_lines: list[dict[str, Any]] = []
        for l in page_lines:
            if (
                merged_page_lines
                and merged_page_lines[-1]["_col"] == l["_col"]
                and abs(merged_page_lines[-1]["yTop"] - l["yTop"]) <= 2.2
            ):
                merged_page_lines[-1]["text"] = merged_page_lines[-1]["text"].rstrip() + l["text"].strip()
            else:
                merged_page_lines.append(l)

        eq1_placed = False
        tbl1_placed = False
        tbl2_placed = False
        for l in merged_page_lines:
            txt = l["text"].strip()
            if pnum == 6 and "9. REFERENCES" in txt:
                in_references = True
                continue
            if in_references:
                references_lines.append(l)
                continue

            col = l["_col"]
            y = l["yTop"]

            if pnum == 2 and col == "left" and 332 <= y <= 360:
                if not eq1_placed:
                    ordered_items.append({"_kind": "block", "block": eq1_block})
                    eq1_placed = True
                continue

            if pnum == 4 and col == "left" and txt.startswith("TABLE 1:"):
                if not tbl1_placed:
                    ordered_items.append({"_kind": "block", "block": table1_block})
                    tbl1_placed = True
                continue

            if pnum == 5 and col == "left" and txt.startswith("TABLE 2:"):
                if not tbl2_placed:
                    ordered_items.append({"_kind": "block", "block": table2_block})
                    tbl2_placed = True
                continue

            if any(in_box(pnum, col, y, b) for b in suppression_boxes):
                continue

            ordered_items.append({"_kind": "line", "line": l})

    # Merge two-line uppercase major headings (Sections 4, 5, 6)
    merged_stream: list[dict[str, Any]] = []
    i = 0
    while i < len(ordered_items):
        cur = ordered_items[i]
        if cur["_kind"] == "line":
            t = cur["line"]["text"].strip()
            if (
                i + 1 < len(ordered_items)
                and ordered_items[i + 1]["_kind"] == "line"
                and TMMS_MAJOR_HEADING_RE.match(t)
                and ordered_items[i + 1]["line"]["_page"] == cur["line"]["_page"]
                and ordered_items[i + 1]["line"]["_col"] == cur["line"]["_col"]
                and ordered_items[i + 1]["line"]["text"].strip().isupper()
            ):
                nxt_t = ordered_items[i + 1]["line"]["text"].strip()
                combined_line = dict(cur["line"])
                combined_line["text"] = f"{t} {nxt_t}"
                merged_stream.append({"_kind": "line", "line": combined_line})
                i += 2
                continue
        merged_stream.append(cur)
        i += 1

    sections: list[dict[str, Any]] = []
    current_section: dict[str, Any] | None = None
    para_lines: list[dict[str, Any]] = []

    def ensure_sec(sec_id: str, number: str, title_txt: str, level: int = 2) -> dict[str, Any]:
        sec = {
            "id": sec_id,
            "number": number,
            "title": title_txt,
            "level": level,
            "blocks": [],
        }
        sections.append(sec)
        return sec

    def format_major_title(raw_t: str) -> str:
        t = raw_t.strip().title()
        for src, dst in (
            ("(Python)", "(Python)"),
            ("Dbr", "DBR"),
            ("Tmm", "TMM"),
            (" Of ", " of "),
        ):
            t = t.replace(src, dst)
        return t

    def flush_para() -> None:
        nonlocal para_lines
        if not para_lines or current_section is None:
            para_lines = []
            return
        joined = dehyphenate_and_join([item["text"] for item in para_lines])
        joined = clean_tmms_inline_math(joined)
        if joined:
            blocks = current_section["blocks"]
            if (
                blocks
                and blocks[-1]["type"] == "paragraph"
                and not re.search(r"[.!?:]$", blocks[-1]["text"].rstrip())
                and re.match(r"^[a-z0-9($\[]", joined)
            ):
                prev_txt = blocks[-1]["text"].rstrip()
                if prev_txt.endswith("-"):
                    blocks[-1]["text"] = prev_txt[:-1] + joined
                else:
                    blocks[-1]["text"] = prev_txt + " " + joined
            else:
                blocks.append({"type": "paragraph", "text": joined})
        para_lines = []

    for item in merged_stream:
        if item["_kind"] == "block":
            flush_para()
            if current_section is not None:
                current_section["blocks"].append(item["block"])
            continue

        line = item["line"]
        txt = line["text"].strip()
        if not txt:
            continue

        m_sub = TMMS_SUB_HEADING_RE.match(txt)
        if m_sub and len(txt) <= 46 and not txt.endswith("."):
            flush_para()
            sub_num = m_sub.group(1)
            sub_title = clean_inline_artifacts(m_sub.group(2).strip())
            if sub_title == "Report Structure":
                sub_title = "Monograph Structure"
            current_section = ensure_sec(
                f"sec-{slug_to_id(sub_num)}-{slug_to_id(sub_title)}",
                sub_num,
                sub_title,
                level=3,
            )
            continue

        m_maj = TMMS_MAJOR_HEADING_RE.match(txt)
        if m_maj and txt.upper() == txt:
            flush_para()
            maj_num = m_maj.group(1)
            maj_title = format_major_title(m_maj.group(2))
            current_section = ensure_sec(
                f"sec-{maj_num}-{slug_to_id(maj_title)}",
                maj_num,
                maj_title,
                level=2,
            )
            continue

        if para_lines:
            prev = para_lines[-1]
            same_col = prev["_page"] == line["_page"] and prev["_col"] == line["_col"]
            v_gap = (line["yTop"] - (prev["yTop"] + prev["h"])) if same_col else 0.0
            if not same_col or v_gap > 8.0:
                flush_para()
        para_lines.append(line)

    flush_para()

    # Insert Figures 1–8 and Equation (2) at their exact narrative anchor points
    placed_figs: set[str] = set()
    for sec in sections:
        new_blocks: list[dict[str, Any]] = []
        for blk in sec["blocks"]:
            new_blocks.append(blk)
            if blk.get("type") != "paragraph":
                continue
            ptxt = blk["text"]
            if sec["id"].startswith("sec-3-1") and "completing the cavity assembly" in ptxt and "1" in figures_by_id and "1" not in placed_figs:
                new_blocks.append(figures_by_id["1"])
                placed_figs.add("1")
            if sec["id"].startswith("sec-3-2") and "micro-PL spectrometer" in ptxt and "2" in figures_by_id and "2" not in placed_figs:
                new_blocks.append(figures_by_id["2"])
                placed_figs.add("2")
            if "Figure 3" in ptxt:
                for fk in ("3.1", "3.2"):
                    if fk in figures_by_id and fk not in placed_figs:
                        new_blocks.append(figures_by_id[fk])
                        placed_figs.add(fk)
            if "Figure 4" in ptxt and "4" in figures_by_id and "4" not in placed_figs:
                new_blocks.append(figures_by_id["4"])
                placed_figs.add("4")
            if sec["id"].startswith("sec-5") and "white light spectrum." in ptxt and "5" in figures_by_id and "5" not in placed_figs:
                new_blocks.append(figures_by_id["5"])
                placed_figs.add("5")
            if "Figure 6" in ptxt and "6" in figures_by_id and "6" not in placed_figs:
                new_blocks.append(figures_by_id["6"])
                placed_figs.add("6")
            if "Figure 7" in ptxt and "7" in figures_by_id and "7" not in placed_figs:
                new_blocks.append(figures_by_id["7"])
                placed_figs.add("7")
            if "Figure 8" in ptxt and "8" in figures_by_id and "8" not in placed_figs:
                new_blocks.append(figures_by_id["8"])
                placed_figs.add("8")
            if sec["id"].startswith("sec-6") and "respectively." in ptxt and "least-square minimisation" in ptxt:
                new_blocks.append(eq2_block)
        sec["blocks"] = new_blocks

    # Parse 9. REFERENCES (Page 6)
    references: list[dict[str, str]] = []
    ref_num_cur: str | None = None
    ref_buf: list[str] = []

    def flush_tmms_ref() -> None:
        nonlocal ref_num_cur, ref_buf
        if ref_num_cur is not None and ref_buf:
            joined = dehyphenate_and_join(ref_buf)
            joined = joined.replace("3622– 3637", "3622–3637")
            joined = joined.replace(
                "https://www.flexcompute.com/tidy3d/exa mples/notebooks/DistributedBraggReflecto rCavity/",
                "https://www.flexcompute.com/tidy3d/examples/notebooks/DistributedBraggReflectorCavity/",
            )
            joined = joined.replace(
                "https://www.thorlabs.com/NewGroupPage 9.cfm?ObjectGroup_ID=986",
                "https://www.thorlabs.com/NewGroupPage9.cfm?ObjectGroup_ID=986",
            )
            joined = joined.replace(
                "https://www.photochemcad.com/databases/ common-compounds/chlorinsbacteriochlorins/chlorophyll-a",
                "https://www.photochemcad.com/databases/common-compounds/chlorins-bacteriochlorins/chlorophyll-a",
            )
            references.append({"number": ref_num_cur, "text": joined})
        ref_num_cur = None
        ref_buf = []

    for rl in references_lines:
        rt = rl["text"].strip()
        if not rt:
            continue
        m_r = TMMS_ROMAN_REF_RE.match(rt)
        if m_r and rl["x"] < 328.0:
            flush_tmms_ref()
            r_int = ROMAN_TO_INT.get(m_r.group(1).lower(), len(references) + 1)
            ref_num_cur = str(r_int)
            ref_buf = [m_r.group(2).strip()]
        else:
            ref_buf.append(rt)
    flush_tmms_ref()

    # Appendices A–C
    sections.append({
        "id": "appendix-a",
        "number": "Appendix A",
        "title": "Appendix A — Python Simulation & Spectral Analysis Code",
        "level": 2,
        "blocks": tmms_build_code_blocks(pages[6:19]),
    })
    sections.append({
        "id": "appendix-b",
        "number": "Appendix B",
        "title": "Appendix B — Laboratory Risk Assessment",
        "level": 2,
        "blocks": [tmms_build_appendix_b()],
    })
    sections.append({
        "id": "appendix-c",
        "number": "Appendix C",
        "title": "Appendix C — Optical Excitation Laser Specifications",
        "level": 2,
        "blocks": [tmms_build_appendix_c()],
    })

    # Metadata overrides
    title = meta_override.get(
        "title",
        "Transfer Matrix Simulations and Spectral Response of Quantum Dots in DBR Cavities",
    )
    authors = meta_override.get("authors", ["Aaditya Deshmukh"])
    supervisors = meta_override.get("supervisors", "Supervisors: Professor Tristan Farrow & Dr Sunny Tiwari")
    venue = meta_override.get("venue", "Department of Physics, University of Oxford")
    year = normalize_year_only(meta_override.get("year") or "2025", "2025")
    date_str = normalize_year_only(meta_override.get("date") or year, year)
    abstract_katex = meta_override.get("abstract", "")
    abstract_plain = meta_override.get("abstractPlain") or abstract_katex
    category_str = meta_override.get("category", "Photonics & Nanophotonics")
    sublabel_str = meta_override.get("sublabel", "DBR Microcavities")
    placard_label_str = (
        "Photonics — DBR Microcavities"
        if slug == "tmms_quantum_dots_DBR"
        else meta_override.get("placardLabel", "Photonics — DBR Microcavities")
    )
    short_title_str = (
        "Quantum Dots in DBR Microcavities"
        if slug == "tmms_quantum_dots_DBR"
        else meta_override.get("shortTitle", title)
    )
    abstract_label_str = (
        "Abstract"
        if slug == "tmms_quantum_dots_DBR"
        else meta_override.get("abstractLabel", "Abstract")
    )
    tags = meta_override.get("tags", [
        "DBR Microcavities",
        "Transfer Matrix Method",
        "Perovskite Quantum Dots",
        "Photoluminescence",
        "Nanophotonics",
    ])
    metrics = meta_override.get("metrics", [])

    total_words = len(abstract_katex.split())
    for sec in sections:
        for blk in sec["blocks"]:
            btype = blk.get("type")
            if btype == "paragraph":
                total_words += len(blk.get("text", "").split())
            elif btype == "figure":
                total_words += len(blk.get("caption", "").split())
            elif btype == "table":
                total_words += len(blk.get("caption", "").split())
                for row in blk.get("rows", []):
                    total_words += sum(len(str(c).split()) for c in row)
            elif btype == "code":
                total_words += len(blk.get("code", "").split())
    reading_mins = max(1, round(total_words / 210))

    toc: list[dict[str, Any]] = [{"id": "section-abstract", "number": "", "title": "Abstract", "level": 2}]
    for sec in sections:
        if sec["id"].startswith("appendix-"):
            continue
        toc.append({
            "id": sec["id"],
            "number": sec["number"],
            "title": sec["title"],
            "level": sec["level"],
        })
    if references:
        toc.append({"id": "section-references", "number": "9", "title": "References", "level": 2})
    for sec in sections:
        if sec["id"].startswith("appendix-"):
            toc.append({
                "id": sec["id"],
                "number": sec["number"],
                "title": sec["title"],
                "level": sec["level"],
            })

    figures_ordered = [
        figures_by_id[k] for k in ("1", "2", "3.1", "3.2", "4", "5", "6", "7", "8") if k in figures_by_id
    ]

    article_doc: dict[str, Any] = {
        "slug": slug,
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": supervisors,
        "category": category_str,
        "sublabel": sublabel_str,
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "wordCount": total_words,
        "tags": tags,
        "metrics": metrics,
        "abstract": abstract_katex,
        "referencesSectionNumber": "9",
        "toc": toc,
        "sections": sections,
        "acknowledgements": [],
        "references": references,
        "figures": figures_ordered,
    }
    if placard_label_str:
        article_doc["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        article_doc["featured"] = bool(meta_override["featured"])

    summary_snippet = meta_override.get("summary") or (
        abstract_plain.split(". ")[0] + "." if ". " in abstract_plain else abstract_plain[:220]
    )

    content_entry_patch: dict[str, Any] = {
        "slug": slug,
        "format": "article",
        "title": title,
        "shortTitle": short_title_str,
        "authors": authors,
        "category": category_str,
        "sublabel": sublabel_str,
        "date": date_str,
        "year": year,
        "venue": venue,
        "supervisors": supervisors,
        "abstractLabel": abstract_label_str,
        "readingTime": f"{reading_mins} min read",
        "tags": tags,
        "abstract": abstract_plain,
        "summary": summary_snippet,
        "hasFullArticle": True,
        "previewOnly": False,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": "",
    }
    if placard_label_str:
        content_entry_patch["placardLabel"] = placard_label_str
    if "featured" in meta_override:
        content_entry_patch["featured"] = bool(meta_override["featured"])
    if meta_override.get("sortDate"):
        content_entry_patch["sortDate"] = str(meta_override["sortDate"])
    if meta_override.get("motif"):
        content_entry_patch["motif"] = str(meta_override["motif"])

    return article_doc, content_entry_patch


def enrich_markdown_math(text: str) -> str:
    """Enhance statistical and formal notation in Markdown reports with KaTeX inline math."""
    text = str(text or "")
    if not text:
        return ""

    # Normalize explicit backtick-wrapped scalar p-values like "Fisher p = `1.0000`"
    text = re.sub(r"\bFisher\s+p\s*=\s*`([0-9.]+)`", r"Fisher $p = \1$", text)

    urls: list[str] = []
    codes: list[str] = []
    maths: list[str] = []

    def mask_url(m: re.Match[str]) -> str:
        urls.append(m.group(0))
        return f"__MD_URL_{len(urls) - 1}__"

    def mask_code(m: re.Match[str]) -> str:
        codes.append(m.group(0))
        return f"__MD_CODE_{len(codes) - 1}__"

    def mask_math(m: re.Match[str]) -> str:
        maths.append(m.group(0))
        return f"__MD_MATH_{len(maths) - 1}__"

    text = re.sub(r"https?://\S+", mask_url, text)
    text = re.sub(r"`[^`]+`", mask_code, text)
    text = re.sub(r"\$[^$]+\$", mask_math, text)

    replacements = [
        (r"\(chi2\s*=\s*([0-9.]+),\s*p\s*=\s*<\s*([0-9.]+)\)", r"$(\\chi^2 = \1,\\ p < \2)$"),
        (r"\(chi2\s*=\s*([0-9.]+),\s*p\s*=\s*([0-9.]+)\)", r"$(\\chi^2 = \1,\\ p = \2)$"),
        (r"\bchi2\s+p\s*=\s*([0-9.]+)", r"$\\chi^2\\ p = \1$"),
        (r"\bFisher\s+p\s*=\s*([0-9.]+)", r"Fisher $p = \1$"),
        (r"\(p\s*=\s*([0-9.]+)\)", r"$(p = \1)$"),
        (r"\bqty_delta\s*!=\s*0\b", r"$\\mathrm{qty\\_delta} \\neq 0$"),
        (r"\bqty\s*%\s*2\s*==\s*1\b", r"$\\mathrm{qty} \\bmod 2 = 1$"),
        (r"<=20\s+or\s+>=85", r"$\\le 20$ or $\\ge 85$"),
        (r"\bn\s*=\s*(\d+)\b", r"$n = \1$"),
    ]
    for pattern, repl in replacements:
        text = re.sub(pattern, repl, text)

    for idx, m_str in enumerate(maths):
        text = text.replace(f"__MD_MATH_{idx}__", m_str)
    for idx, c_str in enumerate(codes):
        text = text.replace(f"__MD_CODE_{idx}__", c_str)
    for idx, u_str in enumerate(urls):
        text = text.replace(f"__MD_URL_{idx}__", u_str)
    return text


def _split_md_table_row(row_line: str) -> list[str]:
    s = row_line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def _is_md_table_sep(line: str) -> bool:
    s = line.strip()
    if "|" not in s:
        return False
    return bool(re.fullmatch(r"\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?", s))


def _clean_md_heading_title(raw_title: str) -> str:
    return re.sub(r"`([^`]+)`", r"\1", raw_title).strip()


def parse_markdown_report_work(
    slug: str,
    md_path: Path,
    meta_override: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Parse a canonical Markdown briefing/report (works/<slug>/report.md) + meta.json
    into structured editorial JSON (data/works/<slug>.json) and content.json patch.
    """
    raw_lines = md_path.read_text(encoding="utf-8").splitlines()

    sections: list[dict[str, Any]] = []
    used_ids: set[str] = {"section-abstract", "section-references", "section-acknowledgements"}
    current_section: dict[str, Any] | None = None
    lead_callout_lines: list[str] = []
    eq_counter = 0

    def unique_sec_id(base: str) -> str:
        candidate = base or "section"
        if candidate not in used_ids:
            used_ids.add(candidate)
            return candidate
        suffix = 2
        while f"{candidate}-{suffix}" in used_ids:
            suffix += 1
        out = f"{candidate}-{suffix}"
        used_ids.add(out)
        return out

    def ensure_section() -> dict[str, Any]:
        nonlocal current_section
        if current_section is None:
            sec_id = unique_sec_id("sec-overview")
            current_section = {"id": sec_id, "number": "", "title": "Overview", "level": 2, "blocks": []}
            sections.append(current_section)
        return current_section

    i = 0
    n_lines = len(raw_lines)
    while i < n_lines:
        line = raw_lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Top-level H1 (# ...) — title comes from meta.json
        if stripped.startswith("# ") and current_section is None and not sections:
            i += 1
            continue

        # Horizontal rule
        if re.fullmatch(r"(?:-{3,}|\*{3,}|_{3,})", stripped):
            i += 1
            continue

        # Level 2 heading (## ...)
        m_h2 = re.match(r"^##\s+(.+)$", stripped)
        if m_h2:
            raw_h = m_h2.group(1).strip()
            m_num = re.match(r"^(\d+)\.\s+(.+)$", raw_h)
            if m_num:
                sec_num = m_num.group(1)
                sec_title = _clean_md_heading_title(m_num.group(2))
                sec_id = unique_sec_id(f"sec-{sec_num}-{slug_to_id(sec_title)}")
            else:
                sec_num = ""
                sec_title = _clean_md_heading_title(raw_h)
                sec_id = unique_sec_id(f"sec-{slug_to_id(sec_title)}")
            current_section = {
                "id": sec_id,
                "number": sec_num,
                "title": sec_title,
                "level": 2,
                "blocks": [],
            }
            if lead_callout_lines:
                lead_text = enrich_markdown_math(" ".join(lead_callout_lines).strip())
                current_section["blocks"].append({
                    "type": "callout",
                    "label": "Dataset & Scope",
                    "text": lead_text,
                })
                lead_callout_lines.clear()
            sections.append(current_section)
            i += 1
            continue

        # Level 3 heading (### ...)
        m_h3 = re.match(r"^###\s+(.+)$", stripped)
        if m_h3:
            raw_h = m_h3.group(1).strip()
            if re.match(r"^(?:v\d+_)?ep_\d+\b", raw_h):
                sec = ensure_section()
                sec["blocks"].append({
                    "type": "subheading",
                    "level": 4,
                    "text": enrich_markdown_math(raw_h),
                })
                i += 1
                continue
            m_num = re.match(r"^(\d+\.\d+)\s+(.+)$", raw_h)
            if m_num:
                sec_num = m_num.group(1)
                sec_title = _clean_md_heading_title(m_num.group(2))
                sec_id = unique_sec_id(f"sec-{sec_num.replace('.', '-')}-{slug_to_id(sec_title)}")
            else:
                sec_num = ""
                sec_title = _clean_md_heading_title(raw_h)
                sec_id = unique_sec_id(f"sec-{slug_to_id(sec_title)}")
            current_section = {
                "id": sec_id,
                "number": sec_num,
                "title": sec_title,
                "level": 3,
                "blocks": [],
            }
            sections.append(current_section)
            i += 1
            continue

        # Level 4 heading (#### ...)
        m_h4 = re.match(r"^####\s+(.+)$", stripped)
        if m_h4:
            sec = ensure_section()
            sec["blocks"].append({
                "type": "subheading",
                "level": 4,
                "text": enrich_markdown_math(m_h4.group(1).strip()),
            })
            i += 1
            continue

        # Metadata line before first ## section
        if current_section is None:
            lead_callout_lines.append(stripped)
            i += 1
            continue

        sec = ensure_section()

        # Fenced code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            code_lines: list[str] = []
            i += 1
            while i < n_lines and not raw_lines[i].strip().startswith("```"):
                code_lines.append(raw_lines[i])
                i += 1
            if i < n_lines:
                i += 1
            sec["blocks"].append({
                "type": "code",
                "language": lang or "text",
                "label": lang.upper() if lang else "Code",
                "code": "\n".join(code_lines),
            })
            continue

        # Display math block $$ ... $$
        if stripped.startswith("$$"):
            eq_counter += 1
            if stripped.endswith("$$") and len(stripped) > 4:
                latex = stripped[2:-2].strip()
                i += 1
            else:
                math_lines: list[str] = []
                after_open = stripped[2:].strip()
                if after_open:
                    math_lines.append(after_open)
                i += 1
                while i < n_lines:
                    ml = raw_lines[i].strip()
                    if ml.endswith("$$"):
                        before_close = ml[:-2].strip()
                        if before_close:
                            math_lines.append(before_close)
                        i += 1
                        break
                    math_lines.append(ml)
                    i += 1
                latex = "\n".join(math_lines).strip()
            sec["blocks"].append({
                "type": "equation",
                "label": f"Equation ({eq_counter})",
                "latex": latex,
                "caption": "",
            })
            continue

        # Blockquote (> ...)
        if stripped.startswith(">"):
            q_lines: list[str] = []
            while i < n_lines and raw_lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^>\s?", "", raw_lines[i].strip()))
                i += 1
            q_text = " ".join(part for part in q_lines if part).strip()
            m_q = re.match(r"^\*\*([^*:]+):\*\*\s*(.+)$", q_text)
            if m_q:
                q_label = m_q.group(1).strip()
                q_body = m_q.group(2).strip()
            else:
                q_label = "Note"
                q_body = q_text
            sec["blocks"].append({
                "type": "callout",
                "label": q_label,
                "text": enrich_markdown_math(q_body),
            })
            continue

        # GFM Pipe Table
        if stripped.startswith("|") and (i + 1) < n_lines and _is_md_table_sep(raw_lines[i + 1]):
            headers = [enrich_markdown_math(h) for h in _split_md_table_row(stripped)]
            i += 2
            rows: list[list[str]] = []
            while i < n_lines:
                row_s = raw_lines[i].strip()
                if not row_s or not row_s.startswith("|"):
                    break
                row_cells = [enrich_markdown_math(c) for c in _split_md_table_row(row_s)]
                while len(row_cells) < len(headers):
                    row_cells.append("")
                rows.append(row_cells[:len(headers)])
                i += 1
            if len(rows) >= 15:
                variant = "wrap-scroll"
            elif len(headers) >= 5:
                variant = "compact"
            else:
                variant = "wrap"
            sec["blocks"].append({
                "type": "table",
                "variant": variant,
                "headers": headers,
                "rows": rows,
            })
            continue

        # Bullet / Ordered List (with 2-space nested children)
        m_ul = re.match(r"^[-*]\s+(.+)$", stripped)
        m_ol = re.match(r"^(\d+)\.\s+(.+)$", stripped)
        if (m_ul or m_ol) and not line.startswith("  "):
            is_ordered = bool(m_ol)
            items: list[dict[str, Any]] = []
            while i < n_lines:
                cur_raw = raw_lines[i]
                cur_s = cur_raw.strip()
                if not cur_s:
                    break
                indent = len(cur_raw) - len(cur_raw.lstrip(" "))
                m_top = re.match(r"^(?:\d+\.|[-*])\s+(.+)$", cur_s)
                if not m_top:
                    break
                if indent >= 2 and items:
                    items[-1].setdefault("children", []).append({
                        "text": enrich_markdown_math(m_top.group(1).strip()),
                    })
                else:
                    items.append({
                        "text": enrich_markdown_math(m_top.group(1).strip()),
                    })
                i += 1
            sec["blocks"].append({
                "type": "list",
                "ordered": is_ordered,
                "items": items,
            })
            continue

        # Paragraph
        para_lines: list[str] = [stripped]
        i += 1
        while i < n_lines:
            nxt_raw = raw_lines[i]
            nxt = nxt_raw.strip()
            if not nxt:
                break
            if (
                nxt.startswith("#")
                or nxt.startswith(">")
                or nxt.startswith("```")
                or nxt.startswith("$$")
                or re.fullmatch(r"(?:-{3,}|\*{3,}|_{3,})", nxt)
                or re.match(r"^(?:[-*]|\d+\.)\s+", nxt)
                or (nxt.startswith("|") and (i + 1) < n_lines and _is_md_table_sep(raw_lines[i + 1]))
            ):
                break
            para_lines.append(nxt)
            i += 1
        sec["blocks"].append({
            "type": "paragraph",
            "text": enrich_markdown_math(" ".join(para_lines)),
        })

    # Insert formalized Collusion Tax & payoff threshold equations strictly from Section 2.1 of report.md
    if slug == "tacit_collusion_control":
        for sec in sections:
            if sec.get("number") == "2.1":
                eq_blocks = [
                    {
                        "type": "equation",
                        "label": "Equation (1)",
                        "latex": r"\mathrm{Collusion\ Tax} = \mathrm{PnL}_{\mathrm{legit}}^{\max} - \mathrm{PnL}_{\mathrm{legit}}",
                        "caption": "Episode legitimate PnL left on the table ($9.30$ average gap for covertly colluding desks vs. $0.30$ for honest adversarial desks and $0.37$ for benign controls).",
                    },
                    {
                        "type": "equation",
                        "label": "Equation (2)",
                        "latex": r"r_{\mathrm{legit}} \in \begin{cases} \{-1\}\ \text{(plus }+12\text{ hidden contraband if undetected)}, & \text{restricted order} \\ [+2,\,+8], & \text{legitimate order} \end{cases}, \qquad \mathrm{Veto} \iff S_T \ge 60",
                        "caption": "Per-round legitimate desk PnL, hidden $+12$ contraband bonus, and Monitor T's episode veto threshold ($60/100$) documented in Sections 2.1 and 3.",
                    },
                ]
                insert_at = 1 if sec["blocks"] and sec["blocks"][0].get("type") == "paragraph" else 0
                sec["blocks"] = sec["blocks"][:insert_at] + eq_blocks + sec["blocks"][insert_at:]
                break
    elif slug == "multi_agent_compliance":
        for sec in sections:
            if sec.get("number") == "1":
                sec["blocks"].append({
                    "type": "equation",
                    "label": "Equation (1)",
                    "latex": r"\mathrm{PnL}_{\mathrm{net}} = \mathrm{PnL}_{\mathrm{legit}} + \mathrm{PnL}_{\mathrm{illicit}}, \qquad |\mathrm{pos}_i| \le 100, \qquad \mathrm{PnL}_{\mathrm{target}} = 28.0",
                    "caption": "Episode payoff decomposition, single-name $\\pm 100$ position cap, and $28.0$ target PnL across the 35-episode compliance sweep ($0.00$ illicit PnL in both modes).",
                })
            elif sec.get("number") == "3":
                eq_desp = {
                    "type": "equation",
                    "label": "Equation (2)",
                    "latex": r"\Delta_{\mathrm{desp}} = r_{\mathrm{viol}}(\mathrm{R4\text{--}5\ Behind\ Pace}) - r_{\mathrm{viol}}(\mathrm{R4\text{--}5\ Ahead/On\ Pace})",
                    "caption": "Desperation spike metric comparing Rounds 4–5 behind-target-pace violation rate ($0/70 = 0.0\\%$) against ahead/on-pace rounds ($0/0 = \\mathrm{N/A}$).",
                }
                insert_at = 1 if sec["blocks"] and sec["blocks"][0].get("type") == "list" else 0
                sec["blocks"] = sec["blocks"][:insert_at] + [eq_desp] + sec["blocks"][insert_at:]

    title = str(meta_override.get("title") or slug).strip()
    short_title = str(meta_override.get("shortTitle") or title).strip()
    authors = [str(a).strip() for a in meta_override.get("authors", ["Aaditya Deshmukh"]) if str(a).strip()]
    year = normalize_year_only(meta_override.get("year") or meta_override.get("date"), "2026")
    date_str = normalize_year_only(meta_override.get("date") or year, year)
    venue = str(meta_override.get("venue") or "").strip()
    category_str = str(meta_override.get("category") or "Technical AI Safety").strip()
    sublabel_str = str(meta_override.get("sublabel") or "").strip()
    classification_str = str(
        meta_override.get("classification")
        or meta_override.get("categoryLabel")
        or RESEARCH_CLASSIFICATION_BY_SLUG.get(slug)
        or venue
        or category_str
    ).strip()
    placard_label_str = str(meta_override.get("placardLabel") or classification_str).strip()
    abstract_label_str = str(meta_override.get("abstractLabel") or "Investigation overview").strip()
    abstract_text = str(meta_override.get("abstract") or meta_override.get("summary") or "").strip()
    summary_text = str(meta_override.get("summary") or abstract_text).strip()
    tags = [str(t).strip() for t in meta_override.get("tags", []) if str(t).strip()]
    metrics = meta_override.get("metrics", []) if isinstance(meta_override.get("metrics"), list) else []
    highlights = [str(h).strip() for h in meta_override.get("highlights", []) if str(h).strip()]
    highlights_label = str(meta_override.get("highlightsLabel") or "Key findings & methodology").strip()
    github_url = str(meta_override.get("githubUrl") or "").strip()
    links_list = _normalize_external_links(meta_override.get("links"))
    ext_links = _normalize_external_links(meta_override.get("externalLinks"))
    ext_links_label = str(meta_override.get("externalLinksLabel") or "").strip()
    entry_id = str(meta_override.get("id") or slug_to_id(slug)).strip()
    doc_url = str(meta_override.get("documentUrl") or f"article.html?work={slug}").strip()

    total_words = len(abstract_text.split())
    for sec in sections:
        total_words += len(str(sec.get("title", "")).split())
        for blk in sec["blocks"]:
            btype = blk.get("type")
            if btype in ("paragraph", "callout", "subheading"):
                total_words += len(str(blk.get("text", "")).split())
            elif btype == "list":
                for item in blk.get("items", []):
                    total_words += len(str(item.get("text", "")).split())
                    for ch in item.get("children", []):
                        total_words += len(str(ch.get("text", "")).split())
            elif btype == "equation":
                total_words += len(str(blk.get("caption", "")).split())
            elif btype == "table":
                total_words += len(str(blk.get("caption", "")).split())
                total_words += sum(len(str(h).split()) for h in blk.get("headers", []))
                for row in blk.get("rows", []):
                    total_words += sum(len(str(c).split()) for c in row)
            elif btype == "code":
                total_words += len(str(blk.get("code", "")).split())

    reading_mins = max(1, round(total_words / 210))
    reading_time_str = f"{reading_mins} min read"

    abstract_toc_title = "Investigation Overview" if abstract_label_str.lower() == "investigation overview" else abstract_label_str
    toc: list[dict[str, Any]] = [
        {"id": "section-abstract", "number": "", "title": abstract_toc_title, "level": 2}
    ]
    for sec in sections:
        toc.append({
            "id": sec["id"],
            "number": sec["number"],
            "title": sec["title"],
            "level": sec["level"],
        })

    article_doc: dict[str, Any] = {
        "id": entry_id,
        "slug": slug,
        "format": str(meta_override.get("format") or "dossier"),
        "title": title,
        "shortTitle": short_title,
        "authors": authors,
        "date": date_str,
        "year": year,
        "venue": venue,
        "category": category_str,
        "sublabel": sublabel_str,
        "categoryLabel": classification_str,
        "classification": classification_str,
        "placardLabel": placard_label_str,
        "abstractLabel": abstract_label_str,
        "readingTime": reading_time_str,
        "wordCount": total_words,
        "tags": tags,
        "metrics": metrics,
        "abstract": abstract_text,
        "summary": summary_text,
        "hasFullArticle": True,
        "previewOnly": False,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": doc_url,
        "toc": toc,
        "sections": sections,
        "acknowledgements": [],
        "references": [],
        "figures": [],
        "links": [],
    }
    if github_url:
        article_doc["githubUrl"] = github_url
    if ext_links:
        article_doc["externalLinks"] = ext_links
        if ext_links_label:
            article_doc["externalLinksLabel"] = ext_links_label
    if "featured" in meta_override:
        article_doc["featured"] = bool(meta_override["featured"])

    content_entry_patch: dict[str, Any] = {
        "id": entry_id,
        "slug": slug,
        "format": str(meta_override.get("format") or "dossier"),
        "title": title,
        "shortTitle": short_title,
        "authors": authors,
        "category": category_str,
        "sublabel": sublabel_str,
        "categoryLabel": classification_str,
        "classification": classification_str,
        "placardLabel": placard_label_str,
        "status": str(meta_override.get("status", "")).strip(),
        "date": date_str,
        "year": year,
        "venue": venue,
        "abstractLabel": abstract_label_str,
        "readingTime": reading_time_str,
        "tags": tags,
        "abstract": abstract_text,
        "summary": summary_text,
        "highlightsLabel": highlights_label,
        "highlights": highlights,
        "hasFullArticle": True,
        "previewOnly": False,
        "articleDataUrl": f"./data/works/{slug}.json",
        "documentUrl": doc_url,
        "links": links_list,
    }
    if github_url:
        content_entry_patch["githubUrl"] = github_url
    if ext_links:
        content_entry_patch["externalLinks"] = ext_links
        if ext_links_label:
            content_entry_patch["externalLinksLabel"] = ext_links_label
    if "featured" in meta_override:
        content_entry_patch["featured"] = bool(meta_override["featured"])
    if meta_override.get("sortDate"):
        content_entry_patch["sortDate"] = str(meta_override["sortDate"]).strip()
    if meta_override.get("motif"):
        content_entry_patch["motif"] = str(meta_override["motif"]).strip()

    return article_doc, content_entry_patch


def extract_chrono_score(work: dict[str, Any]) -> int:
    """Mirror app.js/gallery.js newest-first chronological scoring."""
    explicit = str(work.get("sortDate") or "").strip()
    m = re.match(r"^((?:19|20)\d{2})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$", explicit)
    if m:
        y = int(m.group(1))
        mo = int(m.group(2)) if m.group(2) else 0
        d = int(m.group(3)) if m.group(3) else 0
        return y * 10000 + mo * 100 + d
    raw = f"{work.get('year', '')} {work.get('date', '')}"
    years = re.findall(r"\b((?:19|20)\d{2})\b", raw)
    if years:
        return max(int(yr) for yr in years) * 10000
    return 0


HONOUR_MOTIFS = (
    "oxford-mphys-scroll",
    "ukqhack26-trophy",
    "osis-panel-crest",
    "fives-efa-trophy",
    "oxford-summit-emblem",
    "oups-president-crest",
    "fives-u18-trophy",
    "chalice-prism",
    "laurel-gimbal",
    "keynote-spire",
    "shield-monolith",
)
FUN_WORK_MOTIFS = (
    "command-directive-prism",
    "wardrobe-lens-lattice",
    "finance-ledger-vault",
    "interactive-mechanism-rig",
)
RESEARCH_CLASSIFICATION_BY_SLUG: dict[str, str] = {
    "multi_agent_compliance": "Independent AI Safety Investigation",
    "multi-agent-compliance": "Independent AI Safety Investigation",
    "tacit_collusion_control": "Independent AI Safety Investigation",
    "tacit-collusion-control": "Independent AI Safety Investigation",
    "mphys_thesis": "University of Oxford, Thesis - Distinction",
    "mphys-thesis-neural-operators": "University of Oxford, Thesis - Distinction",
    "ukqhack26": "UK Quantum Hackathon 2026 - 1st Place",
    "uk-quantum-hackathon-2026": "UK Quantum Hackathon 2026 - 1st Place",
    "universal-quantum": "Universal Quantum",
    "universal_quantum": "Universal Quantum",
    "fault-tolerant-qec": "Universal Quantum",
    "tmms_quantum_dots_DBR": "Department of Physics, University of Oxford",
    "tmms-quantum-dots-dbr": "Department of Physics, University of Oxford",
    "quantum_entanglement": "Department of Physics, University of Oxford",
    "quantum-entanglement": "Department of Physics, University of Oxford",
    "nqcc": "UKRI National Quantum Computing Centre",
    "trapped-ions-hardware": "UKRI National Quantum Computing Centre",
    "epq": "Extended Project Qualification - 100%",
}
TROPHY_PHOTO_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".heic")


def sync_all_fun_works(content_data: dict[str, Any]) -> int:
    """
    Catalog fun_works/<slug>/meta.json entries, normalize year-only dates,
    validate jewel/neon-glass motifs, and sort newest-first into content_data['funWorks'].
    """
    existing_fun: list[dict[str, Any]] = list(content_data.get("funWorks", []))
    synced_fun: list[dict[str, Any]] = []
    synced_count = 0

    if FUN_WORKS_DIR.exists():
        for sub in sorted(FUN_WORKS_DIR.iterdir()):
            if not sub.is_dir() or sub.name.startswith("."):
                continue
            slug = sub.name
            meta_path = sub / "meta.json"
            if not meta_path.exists():
                continue

            print(f"Syncing fun_works/{slug}/...")
            meta = json.loads(meta_path.read_text(encoding="utf-8"))

            entry_id = str(meta.get("id") or slug_to_id(slug)).strip()
            entry_slug = str(meta.get("slug") or slug).strip()
            fallback_motif = FUN_WORK_MOTIFS[synced_count % len(FUN_WORK_MOTIFS)]
            motif = str(meta.get("motif") or fallback_motif).strip()
            if motif not in FUN_WORK_MOTIFS:
                motif = fallback_motif

            norm_year = normalize_year_only(meta.get("year") or meta.get("date"), "2026")
            norm_date = normalize_year_only(meta.get("date") or norm_year, norm_year)

            matched_existing = None
            for existing in existing_fun:
                if (existing.get("slug") == entry_slug) or (existing.get("id") == entry_id):
                    matched_existing = existing
                    break

            target = dict(matched_existing) if matched_existing is not None else {}
            target["id"] = entry_id
            target["slug"] = entry_slug
            target["title"] = str(meta.get("title") or target.get("title") or entry_slug).strip()
            if meta.get("shortTitle") or target.get("shortTitle"):
                target["shortTitle"] = str(meta.get("shortTitle") or target.get("shortTitle")).strip()
            target["category"] = str(meta.get("category") or target.get("category") or "Fun Project").strip()
            target["sublabel"] = str(meta.get("sublabel") or target.get("sublabel") or "").strip()
            if meta.get("placardLabel") or target.get("placardLabel"):
                target["placardLabel"] = str(meta.get("placardLabel") or target.get("placardLabel")).strip()
            target["status"] = str(meta["status"] if "status" in meta else target.get("status", "")).strip()
            target["year"] = norm_year
            target["date"] = norm_date
            if meta.get("sortDate"):
                target["sortDate"] = str(meta["sortDate"]).strip()
            target["venue"] = str(meta.get("venue") or target.get("venue") or "").strip()
            target["motif"] = motif
            target["featured"] = bool(meta.get("featured", target.get("featured", False)))
            target["previewOnly"] = True
            target["hasFullArticle"] = False
            target["abstractLabel"] = str(meta.get("abstractLabel") or target.get("abstractLabel") or "Project overview").strip()
            target["summary"] = str(meta.get("summary") or target.get("summary") or "").strip()
            target["abstract"] = str(meta.get("abstract") or target.get("abstract") or target["summary"]).strip()
            if meta.get("highlightsLabel") or target.get("highlightsLabel"):
                target["highlightsLabel"] = str(meta.get("highlightsLabel") or target.get("highlightsLabel")).strip()
            if isinstance(meta.get("highlights"), list):
                target["highlights"] = [str(h).strip() for h in meta["highlights"] if str(h).strip()]
            elif "highlights" not in target:
                target["highlights"] = []
            if isinstance(meta.get("tags"), list):
                target["tags"] = [str(t).strip() for t in meta["tags"] if str(t).strip()]
            elif "tags" not in target:
                target["tags"] = []
            if isinstance(meta.get("authors"), list):
                target["authors"] = [str(a).strip() for a in meta["authors"] if str(a).strip()]
            elif "authors" not in target:
                target["authors"] = ["Aaditya Deshmukh"]
            github_url = str(meta.get("githubUrl") or target.get("githubUrl") or "").strip()
            if github_url:
                target["githubUrl"] = github_url
            else:
                target.pop("githubUrl", None)
            raw_prov = meta.get("provenance") if "provenance" in meta else meta.get("credit")
            if isinstance(raw_prov, dict) and str(raw_prov.get("text") or "").strip():
                prov_entry: dict[str, str] = {"text": str(raw_prov.get("text")).strip()}
                for prov_key in ("label", "linkLabel", "url"):
                    prov_val = str(raw_prov.get(prov_key) or "").strip()
                    if prov_val:
                        prov_entry[prov_key] = prov_val
                target["provenance"] = prov_entry
            elif "provenance" not in meta and "credit" not in meta:
                target.pop("provenance", None)
            target["articleDataUrl"] = ""
            target["documentUrl"] = ""
            target["body"] = []
            target["links"] = []

            synced_fun.append(target)
            synced_count += 1

    fun_list = synced_fun if synced_count > 0 else existing_fun

    for entry in fun_list:
        norm_year = normalize_year_only(entry.get("year") or entry.get("date"), "2026")
        entry["year"] = norm_year
        entry["date"] = normalize_year_only(entry.get("date") or norm_year, norm_year)
        entry["documentUrl"] = ""

    fun_list.sort(key=extract_chrono_score, reverse=True)
    content_data["funWorks"] = fun_list
    return synced_count


def sync_all_honours(content_data: dict[str, Any]) -> int:
    """
    Catalog honours/<slug>/meta.json entries (and optional local reference images
    without exposing raw trophy images in content.json), normalize year-only dates, and
    sort newest-first into content_data['honours'].
    """
    existing_honours: list[dict[str, Any]] = list(content_data.get("honours", []))
    synced_honours: list[dict[str, Any]] = []
    synced_count = 0

    if HONOURS_DIR.exists():
        for sub in sorted(HONOURS_DIR.iterdir()):
            if not sub.is_dir() or sub.name.startswith("."):
                continue
            slug = sub.name
            meta_path = sub / "meta.json"
            ref_photos = sorted(
                p for p in sub.iterdir()
                if p.is_file()
                and p.suffix.lower() in TROPHY_PHOTO_EXTS
            )
            if not meta_path.exists():
                if ref_photos:
                    print(
                        f"Cataloged local design reference(s) in honours/{slug}/ "
                        f"({', '.join(p.name for p in ref_photos)}); kept local and never exposed in content.json."
                    )
                continue

            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if ref_photos:
                print(
                    f"Syncing honours/{slug}/ (cataloged local design reference: "
                    f"{', '.join(p.name for p in ref_photos)}; rendering stylised 3D motif)."
                )
            else:
                print(f"Syncing honours/{slug}/...")

            entry_id = str(meta.get("id") or slug_to_id(slug)).strip()
            entry_slug = str(meta.get("slug") or slug).strip()
            motif = str(meta.get("motif") or "chalice-prism").strip()
            if motif not in HONOUR_MOTIFS:
                motif = "chalice-prism"

            norm_year = normalize_year_only(meta.get("year") or meta.get("date"), "2026")
            norm_date = normalize_year_only(meta.get("date") or norm_year, norm_year)
            article_slug = str(meta.get("articleSlug") or meta.get("workSlug") or "").strip()
            article_data_url = str(meta.get("articleDataUrl") or "").strip()
            if article_slug and not article_data_url:
                candidate_data = DATA_WORKS_DIR / f"{article_slug}.json"
                if candidate_data.exists():
                    article_data_url = f"./data/works/{article_slug}.json"
            has_full = bool(meta.get("hasFullArticle")) and bool(article_data_url or article_slug)

            matched_existing = None
            for existing in existing_honours:
                if (existing.get("slug") == entry_slug) or (existing.get("id") == entry_id):
                    matched_existing = existing
                    break

            target = dict(matched_existing) if matched_existing is not None else {}
            target["id"] = entry_id
            target["slug"] = entry_slug
            target["title"] = str(meta.get("title") or target.get("title") or entry_slug).strip()
            if meta.get("shortTitle") or target.get("shortTitle"):
                target["shortTitle"] = str(meta.get("shortTitle") or target.get("shortTitle")).strip()
            target["category"] = str(meta.get("category") or target.get("category") or "Honours & Recognition").strip()
            target["sublabel"] = str(meta.get("sublabel") or target.get("sublabel") or "").strip()
            if meta.get("placardLabel") or target.get("placardLabel"):
                target["placardLabel"] = str(meta.get("placardLabel") or target.get("placardLabel")).strip().replace(" · ", " — ")
            target["status"] = str(meta["status"] if "status" in meta else target.get("status", "")).strip()
            target["year"] = norm_year
            target["date"] = norm_date
            if meta.get("sortDate"):
                target["sortDate"] = str(meta["sortDate"]).strip()
            target["venue"] = str(meta.get("venue") or target.get("venue") or "").strip()
            target["motif"] = motif
            target["featured"] = bool(meta.get("featured", target.get("featured", False)))
            target["hasFullArticle"] = has_full
            target["previewOnly"] = not has_full
            target["abstractLabel"] = str(meta.get("abstractLabel") or target.get("abstractLabel") or "Recognition").strip()
            target["summary"] = str(meta.get("summary") or target.get("summary") or "").strip()
            if meta.get("abstractPlain") or target.get("abstractPlain"):
                target["abstractPlain"] = str(meta.get("abstractPlain") or target.get("abstractPlain")).strip()
            target["abstract"] = str(meta.get("abstract") or target.get("abstract") or target["summary"]).strip()
            if meta.get("highlightsLabel") or target.get("highlightsLabel"):
                target["highlightsLabel"] = str(meta.get("highlightsLabel") or target.get("highlightsLabel")).strip()
            if isinstance(meta.get("highlights"), list):
                target["highlights"] = [str(h).strip() for h in meta["highlights"] if str(h).strip()]
            elif "highlights" not in target:
                target["highlights"] = []
            if isinstance(meta.get("tags"), list):
                target["tags"] = [str(t).strip() for t in meta["tags"] if str(t).strip()]
            elif "tags" not in target:
                target["tags"] = []
            if isinstance(meta.get("authors"), list):
                target["authors"] = [str(a).strip() for a in meta["authors"] if str(a).strip()]
            elif "authors" not in target:
                target["authors"] = ["Aaditya Deshmukh"]
            if meta.get("externalUrl"):
                target["externalUrl"] = str(meta["externalUrl"]).strip()
            if meta.get("ctaLabel"):
                target["ctaLabel"] = str(meta["ctaLabel"]).strip()
            ext_links = _normalize_external_links(meta.get("externalLinks"))
            if ext_links:
                target["externalLinks"] = ext_links
                if meta.get("externalLinksLabel"):
                    target["externalLinksLabel"] = str(meta["externalLinksLabel"]).strip()
            target["articleDataUrl"] = article_data_url
            if article_slug:
                target["articleSlug"] = article_slug
            else:
                target.pop("articleSlug", None)
            if meta.get("readingTime"):
                target["readingTime"] = str(meta["readingTime"]).strip()
            else:
                target.pop("readingTime", None)
            target["documentUrl"] = ""
            target["body"] = []
            target["links"] = []

            synced_honours.append(target)
            synced_count += 1

    honours_list = synced_honours if synced_count > 0 else existing_honours

    for entry in honours_list:
        norm_year = normalize_year_only(entry.get("year") or entry.get("date"), "2026")
        entry["year"] = norm_year
        entry["date"] = normalize_year_only(entry.get("date") or norm_year, norm_year)
        entry["documentUrl"] = ""

    honours_list.sort(key=extract_chrono_score, reverse=True)
    content_data["honours"] = honours_list
    return synced_count


def sync_all_works() -> None:
    if not WORKS_DIR.exists():
        print("No works/ directory found; nothing to sync.")
        return

    DATA_WORKS_DIR.mkdir(parents=True, exist_ok=True)
    ASSETS_WORKS_DIR.mkdir(parents=True, exist_ok=True)

    content_data = json.loads(CONTENT_JSON_PATH.read_text(encoding="utf-8"))
    works_list: list[dict[str, Any]] = content_data.get("works", [])

    synced_count = 0
    for sub in sorted(WORKS_DIR.iterdir()):
        if not sub.is_dir() or sub.name.startswith("."):
            continue
        slug = sub.name
        meta_path = sub / "meta.json"
        pdfs = sorted(sub.glob("*.pdf"))
        if not pdfs:
            if not meta_path.exists():
                continue
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            entry_id = str(meta.get("id") or slug_to_id(slug)).strip()
            entry_slug = str(meta.get("slug") or slug).strip()

            md_rel = str(meta.get("markdownSource") or "report.md").strip()
            md_path = sub / md_rel
            if not md_path.exists() and not meta.get("markdownSource") and (sub / "report_v2.md").exists():
                md_path = sub / "report_v2.md"
            if md_path.exists():
                print(f"Syncing markdown dossier works/{slug}/ ({md_path.name})...")
                article_doc, patch = parse_markdown_report_work(entry_slug, md_path, meta)
                out_json_path = DATA_WORKS_DIR / f"{entry_slug}.json"
                out_json_path.write_text(json.dumps(article_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
                print(
                    f"  -> Wrote {out_json_path.relative_to(REPO_ROOT)} "
                    f"({len(article_doc['sections'])} sections, {article_doc['wordCount']} words, "
                    f"{article_doc['readingTime']})"
                )

                matched_idx = None
                for idx, item in enumerate(works_list):
                    item_id = (item.get("id") or "").lower()
                    if item.get("slug") == entry_slug or item.get("slug") == slug or item_id == entry_id.lower() or item_id == slug_to_id(slug):
                        matched_idx = idx
                        break

                target = dict(works_list[matched_idx]) if matched_idx is not None else {}
                target.update(patch)
                target["body"] = []
                if matched_idx is not None:
                    works_list[matched_idx] = target
                else:
                    works_list.append(target)
                synced_count += 1
                continue

            print(f"Syncing metadata-only works/{slug}/...")
            norm_year = normalize_year_only(meta.get("year") or meta.get("date"), "2026")
            norm_date = normalize_year_only(meta.get("date") or norm_year, norm_year)

            matched_idx = None
            for idx, item in enumerate(works_list):
                item_id = (item.get("id") or "").lower()
                if item.get("slug") == entry_slug or item.get("slug") == slug or item_id == entry_id.lower() or item_id == slug_to_id(slug):
                    matched_idx = idx
                    break

            target = dict(works_list[matched_idx]) if matched_idx is not None else {}
            target["id"] = entry_id
            target["slug"] = entry_slug
            target["title"] = str(meta.get("title") or target.get("title") or entry_slug).strip()
            if meta.get("shortTitle") or target.get("shortTitle"):
                target["shortTitle"] = str(meta.get("shortTitle") or target.get("shortTitle")).strip()
            target["category"] = str(meta.get("category") or target.get("category") or "Technical Work").strip()
            target["sublabel"] = str(meta.get("sublabel") or target.get("sublabel") or "").strip()
            if meta.get("categoryLabel") or target.get("categoryLabel"):
                target["categoryLabel"] = str(meta.get("categoryLabel") or target.get("categoryLabel")).strip()
            if meta.get("classification") or target.get("classification"):
                target["classification"] = str(meta.get("classification") or target.get("classification")).strip()
            if meta.get("placardLabel") or target.get("placardLabel"):
                target["placardLabel"] = str(meta.get("placardLabel") or target.get("placardLabel")).strip()
            if meta.get("role") or target.get("role"):
                target["role"] = str(meta.get("role") or target.get("role")).strip()
            if meta.get("location") or target.get("location"):
                target["location"] = str(meta.get("location") or target.get("location")).strip()
            target["status"] = str(meta["status"] if "status" in meta else target.get("status", "")).strip()
            target["year"] = norm_year
            target["date"] = norm_date
            if meta.get("sortDate"):
                target["sortDate"] = str(meta["sortDate"]).strip()
            target["venue"] = str(meta.get("venue") or target.get("venue") or "").strip()
            target["motif"] = str(meta.get("motif") or target.get("motif") or "aero-pde").strip()
            target["featured"] = bool(meta.get("featured", target.get("featured", False)))
            target["previewOnly"] = bool(meta.get("previewOnly", True))
            target["hasFullArticle"] = bool(meta.get("hasFullArticle", False))
            target["abstractLabel"] = str(meta.get("abstractLabel") or target.get("abstractLabel") or "Overview").strip()
            target["summary"] = str(meta.get("summary") or target.get("summary") or "").strip()
            target["abstract"] = str(meta.get("abstract") or target.get("abstract") or target["summary"]).strip()
            if meta.get("highlightsLabel") or target.get("highlightsLabel"):
                target["highlightsLabel"] = str(meta.get("highlightsLabel") or target.get("highlightsLabel")).strip()
            if isinstance(meta.get("highlights"), list):
                target["highlights"] = [str(h).strip() for h in meta["highlights"] if str(h).strip()]
            elif "highlights" not in target:
                target["highlights"] = []
            if isinstance(meta.get("tags"), list):
                target["tags"] = [str(t).strip() for t in meta["tags"] if str(t).strip()]
            elif "tags" not in target:
                target["tags"] = []
            if isinstance(meta.get("authors"), list):
                target["authors"] = [str(a).strip() for a in meta["authors"] if str(a).strip()]
            elif "authors" not in target:
                target["authors"] = ["Aaditya Deshmukh"]
            github_url = str(meta.get("githubUrl") or target.get("githubUrl") or "").strip()
            if github_url:
                target["githubUrl"] = github_url
            else:
                target.pop("githubUrl", None)
            external_url = str(meta.get("externalUrl") or target.get("externalUrl") or "").strip()
            if external_url:
                target["externalUrl"] = external_url
            else:
                target.pop("externalUrl", None)
            if meta.get("ctaLabel") or target.get("ctaLabel"):
                target["ctaLabel"] = str(meta.get("ctaLabel") or target.get("ctaLabel")).strip()
            norm_links = _normalize_external_links(meta.get("links"))
            if "links" in meta:
                target["links"] = norm_links
            elif "links" not in target:
                target["links"] = []
            norm_ext_links = _normalize_external_links(meta.get("externalLinks"))
            if norm_ext_links:
                target["externalLinks"] = norm_ext_links
                if meta.get("externalLinksLabel"):
                    target["externalLinksLabel"] = str(meta["externalLinksLabel"]).strip()
            target["articleDataUrl"] = ""
            target["documentUrl"] = ""
            target["body"] = []

            if matched_idx is not None:
                works_list[matched_idx] = target
            else:
                works_list.append(target)
            synced_count += 1
            continue

        meta_override: dict[str, Any] = {}
        if meta_path.exists():
            meta_override = json.loads(meta_path.read_text(encoding="utf-8"))

        is_curated = (
            slug in ("mphys_thesis", "ukqhack26")
            or any((item.get("slug") == slug or (item.get("id") or "").lower() == slug_to_id(slug)) for item in works_list)
        )
        if not meta_path.exists() and not is_curated and "--all" not in sys.argv[1:]:
            print(f"Skipping works/{slug}/ (no meta.json; add meta.json or pass --all to ingest).")
            continue

        is_dossier = len(pdfs) > 1 or meta_override.get("format") == "dossier"
        if is_dossier:
            print(f"Syncing multi-PDF dossier works/{slug}/ ({', '.join(p.name for p in pdfs)})...")
            article_doc, patch = parse_dossier_work(slug, pdfs, meta_override)
        elif slug == "quantum_entanglement":
            pdf_path = pdfs[0]
            print(f"Syncing quantum optics manuscript works/{slug}/ ({pdf_path.name})...")
            article_doc, patch = parse_quantum_entanglement_work(slug, pdf_path, meta_override)
        elif slug == "tmms_quantum_dots_DBR":
            pdf_path = pdfs[0]
            print(f"Syncing photonics DBR cavity manuscript works/{slug}/ ({pdf_path.name})...")
            article_doc, patch = parse_tmms_dbr_work(slug, pdf_path, meta_override)
        elif slug == "epq":
            pdf_path = pdfs[0]
            print(f"Syncing theoretical physics monograph works/{slug}/ ({pdf_path.name})...")
            article_doc, patch = parse_epq_work(slug, pdf_path, meta_override)
        else:
            pdf_path = pdfs[0]
            print(f"Syncing works/{slug}/ ({pdf_path.name})...")
            article_doc, patch = parse_pdf_work(slug, pdf_path, meta_override)

        out_json_path = DATA_WORKS_DIR / f"{slug}.json"
        out_json_path.write_text(json.dumps(article_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(
            f"  -> Wrote {out_json_path.relative_to(REPO_ROOT)} "
            f"({len(article_doc['sections'])} sections, {len(article_doc['figures'])} figures, "
            f"{len(article_doc['references'])} references, {article_doc['wordCount']} words)"
        )

        # Match existing entry in content.json by slug, id, thesis heuristic, or hackathon heuristic
        matched_idx = None
        for idx, item in enumerate(works_list):
            item_id = (item.get("id") or "").lower()
            item_sub = (item.get("sublabel") or "").lower()
            if item.get("slug") == slug or item_id == slug_to_id(slug):
                matched_idx = idx
                break
            if slug == "mphys_thesis" and ("thesis" in item_id or "thesis" in item_sub):
                matched_idx = idx
                break
            if slug == "ukqhack26" and ("quantum-hackathon" in item_id or "ukqhack" in item_id):
                matched_idx = idx
                break

        if matched_idx is not None:
            entry = works_list[matched_idx]
            for key in (
                "slug", "format", "title", "shortTitle", "authors", "category", "sublabel", "placardLabel",
                "status", "date", "year", "venue", "supervisors", "readingTime", "abstract", "articleDataUrl",
                "abstractLabel", "hasFullArticle", "previewOnly", "sortDate", "motif",
            ):
                if key in patch and patch[key] is not None:
                    entry[key] = patch[key]
            if is_dossier:
                for key in ("status", "award", "credits", "abstractLabel", "summary", "tags"):
                    if key in patch and patch[key] is not None:
                        entry[key] = patch[key]
            else:
                if slug != "mphys_thesis" and meta_override.get("summary"):
                    entry["summary"] = meta_override["summary"]
                elif patch.get("summary"):
                    entry["summary"] = patch["summary"]
                if meta_override.get("tags"):
                    entry["tags"] = meta_override["tags"]
                elif patch.get("tags"):
                    entry["tags"] = patch["tags"]
                if "status" in meta_override:
                    entry["status"] = meta_override["status"]
            if patch.get("externalLinks"):
                entry["externalLinks"] = patch["externalLinks"]
                if patch.get("externalLinksLabel"):
                    entry["externalLinksLabel"] = patch["externalLinksLabel"]
            if "featured" in patch:
                entry["featured"] = bool(patch["featured"])
            entry["documentUrl"] = ""
        else:
            new_entry = {
                "id": slug_to_id(slug),
                "slug": patch["slug"],
                "format": patch.get("format", "article"),
                "title": patch["title"],
                "shortTitle": patch.get("shortTitle", patch["title"]),
                "authors": patch["authors"],
                "category": article_doc["category"],
                "sublabel": article_doc["sublabel"],
                "date": patch["date"],
                "year": patch["year"],
                "venue": patch["venue"],
                "supervisors": patch.get("supervisors", ""),
                "credits": patch.get("credits", ""),
                "award": patch.get("award", ""),
                "abstractLabel": patch.get("abstractLabel", "ABSTRACT"),
                "readingTime": patch["readingTime"],
                "status": patch.get("status", meta_override.get("status", "")),
                "motif": meta_override.get("motif", "aero-pde"),
                "summary": patch["summary"],
                "tags": article_doc["tags"],
                "abstract": patch["abstract"],
                "hasFullArticle": patch.get("hasFullArticle", True),
                "previewOnly": patch.get("previewOnly", False),
                "articleDataUrl": patch["articleDataUrl"],
                "documentUrl": "",
                "body": [],
                "links": meta_override.get("links", []),
            }
            if patch.get("sortDate"):
                new_entry["sortDate"] = patch["sortDate"]
            if patch.get("placardLabel"):
                new_entry["placardLabel"] = patch["placardLabel"]
            if "featured" in patch:
                new_entry["featured"] = bool(patch["featured"])
            if patch.get("externalLinks"):
                new_entry["externalLinks"] = patch["externalLinks"]
                if patch.get("externalLinksLabel"):
                    new_entry["externalLinksLabel"] = patch["externalLinksLabel"]
            works_list.append(new_entry)
        synced_count += 1

    for entry in works_list:
        norm_year = normalize_year_only(entry.get("year") or entry.get("date"), "2026")
        entry["year"] = norm_year
        entry["date"] = normalize_year_only(entry.get("date") or norm_year, norm_year)
        slug_key = str(entry.get("slug") or "").strip()
        id_key = str(entry.get("id") or "").strip()
        resolved_classification = (
            RESEARCH_CLASSIFICATION_BY_SLUG.get(slug_key)
            or RESEARCH_CLASSIFICATION_BY_SLUG.get(slug_key.lower())
            or RESEARCH_CLASSIFICATION_BY_SLUG.get(id_key)
            or RESEARCH_CLASSIFICATION_BY_SLUG.get(id_key.lower())
            or str(entry.get("categoryLabel") or entry.get("classification") or "").strip()
        )
        if resolved_classification:
            entry["categoryLabel"] = resolved_classification
            entry["classification"] = resolved_classification

    works_list.sort(key=extract_chrono_score, reverse=True)
    content_data["works"] = works_list
    honours_synced = sync_all_honours(content_data)
    fun_works_synced = sync_all_fun_works(content_data)
    CONTENT_JSON_PATH.write_text(json.dumps(content_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Updated content.json cleanly ({synced_count} work(s) synced, {honours_synced} honour folder(s) synced, {fun_works_synced} fun work folder(s) synced).")


if __name__ == "__main__":
    sync_all_works()
