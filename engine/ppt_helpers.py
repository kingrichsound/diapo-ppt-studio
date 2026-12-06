"""Reusable PowerPoint authoring helpers for AGY PPT Studio decks.

Provides CJK/Latin dual-font text styling, shadow-free flat cards, clean table
styling, Morph shape-name deduplication, and native editable LaTeX -> OMML
equation rendering (using Microsoft Office's MML2OMML.XSL with a pure-Python
fallback).
"""
from __future__ import annotations

from copy import deepcopy
from functools import lru_cache
import os
from pathlib import Path
import re
from typing import Iterable

from lxml import etree
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

if __package__:
    from .template_cloner import clone_template_slides
else:
    from template_cloner import clone_template_slides

NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
NS_A14 = "http://schemas.microsoft.com/office/drawing/2010/main"
NS_M = "http://schemas.openxmlformats.org/officeDocument/2006/math"
NS_MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS_MATHML = "http://www.w3.org/1998/Math/MathML"
XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"

DEFAULT_FONT_CN = "Microsoft YaHei"
DEFAULT_FONT_EN = "Calibri"
DEFAULT_FONT_MATH = "Cambria Math"

_TCPR_ORDER = [
    f"{{{NS_A}}}{name}"
    for name in (
        "lnL", "lnR", "lnT", "lnB", "lnTlToBr", "lnBlToTr", "cell3D",
        "noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill",
        "headers", "extLst",
    )
]

_RPR_ORDER = [
    f"{{{NS_A}}}{name}"
    for name in (
        "ln",
        "noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill",
        "effectLst", "effectDag",
        "highlight", "uLnTx", "uLn", "uFillTx", "uFill",
        "latin", "ea", "cs", "sym",
        "hlinkClick", "hlinkMouseOver", "rtl", "extLst",
    )
]


def _insert_in_schema_order(parent: etree._Element, element: etree._Element, order: list[str]) -> None:
    """Insert `element` into `parent` respecting ECMA-376 child element order."""
    rank = {qname: idx for idx, qname in enumerate(order)}
    target_rank = rank.get(element.tag, len(order))
    for idx, child in enumerate(parent):
        child_rank = rank.get(child.tag)
        if child_rank is not None and child_rank > target_rank:
            parent.insert(idx, element)
            return
    parent.append(element)


def rgb(value: str | tuple[int, int, int] | RGBColor) -> RGBColor:
    """Convert '#RRGGBB', 'RRGGBB', (r, g, b), or RGBColor into RGBColor."""
    if isinstance(value, RGBColor):
        return value
    if isinstance(value, tuple):
        return RGBColor(*value)
    text = value.strip().lstrip("#")
    if len(text) != 6 or not re.fullmatch(r"[0-9a-fA-F]{6}", text):
        raise ValueError(f"Invalid RGB color: {value!r}")
    return RGBColor.from_string(text.upper())


def rgb_hex(value: str | tuple[int, int, int] | RGBColor) -> str:
    return str(rgb(value)).upper()


def no_shadow(shape) -> None:
    """Disable inherited theme shadow on flat custom shapes."""
    shape.shadow.inherit = False


def strip_slide_timing(slide) -> None:
    """Remove <p:timing> nodes (including inside mc:AlternateContent branches) when clearing sample shapes."""
    root = slide._element
    timing_tag = f"{{{NS_P}}}timing"
    branch_tags = {f"{{{NS_MC}}}Choice", f"{{{NS_MC}}}Fallback"}
    for timing in list(root.findall(timing_tag)):
        root.remove(timing)
    for ac in list(root.findall(f"{{{NS_MC}}}AlternateContent")):
        branches = [ch for ch in ac if ch.tag in branch_tags]
        for br in branches:
            for timing in list(br.findall(timing_tag)):
                br.remove(timing)
        if branches and all(len(br) == 0 for br in branches):
            root.remove(ac)


def dedupe_shape_names(slide, page_num: int, *, preserve_anchors: bool = True) -> int:
    """Prefix non-anchor shape names with the slide number to avoid accidental Morph matches."""
    prefix = f"s{page_num:02d}__"
    occupied = {
        shape.name
        for shape in slide.shapes
        if shape.name and ((preserve_anchors and shape.name.startswith("!!")) or shape.name.startswith(prefix))
    }
    changed = 0
    for index, shape in enumerate(slide.shapes):
        name = shape.name or f"shape_{index}"
        if (preserve_anchors and name.startswith("!!")) or name.startswith(prefix):
            continue
        candidate = f"{prefix}{index}_{name}"
        suffix = 1
        while candidate in occupied:
            candidate = f"{prefix}{index}_{suffix}_{name}"
            suffix += 1
        shape.name = candidate
        occupied.add(candidate)
        changed += 1
    return changed


def set_notes(slide, text: str) -> None:
    """Set speaker notes text cleanly."""
    slide.notes_slide.notes_text_frame.text = text


def set_run_font(
    run,
    size_pt: float | None = None,
    color: str | tuple[int, int, int] | RGBColor | None = None,
    *,
    bold: bool | None = None,
    italic: bool | None = None,
    font_cn: str | None = DEFAULT_FONT_CN,
    font_en: str | None = None,
) -> None:
    """Apply font properties to both Latin (<a:latin>) and East Asian (<a:ea>) typefaces."""
    latin_name = font_en or font_cn
    if latin_name:
        run.font.name = latin_name
    if size_pt is not None:
        run.font.size = Pt(size_pt)
    if bold is not None:
        run.font.bold = bold
    if italic is not None:
        run.font.italic = italic
    if color is not None:
        run.font.color.rgb = rgb(color)
    if font_cn:
        r_pr = run._r.get_or_add_rPr()
        for local in ("ea", "cs"):
            qname = f"{{{NS_A}}}{local}"
            el = r_pr.find(qname)
            if el is None:
                el = etree.Element(qname)
                _insert_in_schema_order(r_pr, el, _RPR_ORDER)
            el.set("typeface", font_cn)


def replace_text_preserve_style(
    shape,
    text: str,
    *,
    size_pt: float | None = None,
    color: str | tuple[int, int, int] | RGBColor | None = None,
    bold: bool | None = None,
    align: PP_ALIGN | None = None,
    font_cn: str | None = None,
    font_en: str | None = None,
    word_wrap: bool | None = None,
) -> None:
    """Replace text in an existing template shape while preserving first-run styling."""
    tf = shape.text_frame
    if word_wrap is not None:
        tf.word_wrap = word_wrap
    p0 = tf.paragraphs[0]
    first_rpr = None
    if p0.runs:
        found = p0.runs[0]._r.find(f"{{{NS_A}}}rPr")
        if found is not None:
            first_rpr = deepcopy(found)
    first_ppr = p0._p.find(f"{{{NS_A}}}pPr")
    saved_ppr = deepcopy(first_ppr) if first_ppr is not None else None

    for extra in list(tf.paragraphs)[1:]:
        p0._p.getparent().remove(extra._p)
    p0.clear()

    for idx, line in enumerate(text.split("\n")):
        p = p0 if idx == 0 else tf.add_paragraph()
        if idx > 0 and saved_ppr is not None and p._p.find(f"{{{NS_A}}}pPr") is None:
            p._p.insert(0, deepcopy(saved_ppr))
        if align is not None:
            p.alignment = align
        r = p.add_run()
        if first_rpr is not None:
            existing = r._r.find(f"{{{NS_A}}}rPr")
            if existing is not None:
                r._r.remove(existing)
            r._r.insert(0, deepcopy(first_rpr))
        r.text = line
        set_run_font(
            r,
            size_pt=size_pt,
            color=color,
            bold=bold,
            font_cn=font_cn,
            font_en=font_en,
        )


def add_flat_card(
    slide,
    left_in: float,
    top_in: float,
    width_in: float,
    height_in: float,
    *,
    fill: str | tuple[int, int, int] | RGBColor | None = "#FFFFFF",
    border: str | tuple[int, int, int] | RGBColor | None = "#D0D7DE",
    border_pt: float = 1.0,
    rounded: bool = True,
    radius: float = 0.06,
    name: str | None = None,
):
    """Add a shadow-free flat rectangle or rounded card."""
    kind = MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE
    shape = slide.shapes.add_shape(kind, Inches(left_in), Inches(top_in), Inches(width_in), Inches(height_in))
    no_shadow(shape)
    if rounded and shape.adjustments:
        shape.adjustments[0] = radius
    if fill is None:
        shape.fill.background()
    else:
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(fill)
    if border is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = rgb(border)
        shape.line.width = Pt(border_pt)
    if name:
        shape.name = name
    return shape


def add_textbox(
    slide,
    left_in: float,
    top_in: float,
    width_in: float,
    height_in: float,
    lines: str | Iterable[str | dict],
    *,
    size_pt: float = 14.0,
    color: str | tuple[int, int, int] | RGBColor = "#1F2937",
    bold: bool = False,
    font_cn: str = DEFAULT_FONT_CN,
    font_en: str | None = None,
    align: PP_ALIGN = PP_ALIGN.LEFT,
    anchor: MSO_ANCHOR = MSO_ANCHOR.TOP,
    line_spacing: float = 1.25,
    space_after_pt: float = 4.0,
    margin_in: tuple[float, float, float, float] = (0.05, 0.03, 0.05, 0.03),
    name: str | None = None,
):
    """Add a textbox with CJK/Latin font safety.

    `lines` may be a string (split on newlines) or an iterable of strings or
    dicts with keys: text, size_pt, color, bold, italic, align, font_cn, font_en.
    """
    box = slide.shapes.add_textbox(Inches(left_in), Inches(top_in), Inches(width_in), Inches(height_in))
    no_shadow(box)
    if name:
        box.name = name
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = Inches(margin_in[0])
    tf.margin_top = Inches(margin_in[1])
    tf.margin_right = Inches(margin_in[2])
    tf.margin_bottom = Inches(margin_in[3])

    items = lines.split("\n") if isinstance(lines, str) else list(lines)
    if not items:
        items = [""]
    for idx, item in enumerate(items):
        spec = {"text": item} if isinstance(item, str) else dict(item)
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.alignment = spec.get("align", align)
        p.line_spacing = spec.get("line_spacing", line_spacing)
        p.space_after = Pt(spec.get("space_after_pt", space_after_pt if idx < len(items) - 1 else 0))
        r = p.add_run()
        r.text = str(spec.get("text", ""))
        set_run_font(
            r,
            size_pt=spec.get("size_pt", size_pt),
            color=spec.get("color", color),
            bold=spec.get("bold", bold),
            italic=spec.get("italic", False),
            font_cn=spec.get("font_cn", font_cn),
            font_en=spec.get("font_en", font_en),
        )
    return box


def _set_cell_borders(cell, border_hex: str, width_emu: int = 9525) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    for side in ("lnL", "lnR", "lnT", "lnB"):
        qname = f"{{{NS_A}}}{side}"
        old = tc_pr.find(qname)
        if old is not None:
            tc_pr.remove(old)
        ln = etree.Element(qname, w=str(width_emu), cap="flat", cmpd="sng", algn="ctr")
        fill = etree.SubElement(ln, f"{{{NS_A}}}solidFill")
        etree.SubElement(fill, f"{{{NS_A}}}srgbClr", val=border_hex)
        etree.SubElement(ln, f"{{{NS_A}}}prstDash", val="solid")
        _insert_in_schema_order(tc_pr, ln, _TCPR_ORDER)


def style_table(
    table,
    *,
    header_fill: str | tuple[int, int, int] | RGBColor = "#1F497D",
    header_text: str | tuple[int, int, int] | RGBColor = "#FFFFFF",
    stripe_fill: str | tuple[int, int, int] | RGBColor = "#F4F7FB",
    base_fill: str | tuple[int, int, int] | RGBColor = "#FFFFFF",
    border_color: str | tuple[int, int, int] | RGBColor = "#CBD5E1",
    text_color: str | tuple[int, int, int] | RGBColor = "#1F2937",
    font_cn: str = DEFAULT_FONT_CN,
    font_en: str | None = None,
    header_pt: float = 13.0,
    body_pt: float = 12.0,
    col_widths_in: list[float] | None = None,
    align_cols: list[PP_ALIGN] | None = None,
) -> None:
    """Style a python-pptx table with clean borders, zebra rows, and CJK fonts."""
    if col_widths_in:
        for col, width in zip(table.columns, col_widths_in):
            col.width = Inches(width)
    b_hex = rgb_hex(border_color)
    h_fill = rgb(header_fill)
    h_text = rgb(header_text)
    s_fill = rgb(stripe_fill)
    b_fill = rgb(base_fill)
    t_col = rgb(text_color)

    for r_idx, row in enumerate(table.rows):
        is_header = r_idx == 0
        row_fill = h_fill if is_header else (s_fill if r_idx % 2 == 0 else b_fill)
        for c_idx, cell in enumerate(row.cells):
            cell.fill.solid()
            cell.fill.fore_color.rgb = row_fill
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.margin_left = Inches(0.08)
            cell.margin_right = Inches(0.08)
            cell.margin_top = Inches(0.05)
            cell.margin_bottom = Inches(0.05)
            _set_cell_borders(cell, b_hex)
            col_align = align_cols[c_idx] if align_cols and c_idx < len(align_cols) else (
                PP_ALIGN.CENTER if is_header else PP_ALIGN.LEFT
            )
            for p in cell.text_frame.paragraphs:
                p.alignment = col_align
                if not p.runs:
                    r = p.add_run()
                    r.text = p.text
                for r in p.runs:
                    set_run_font(
                        r,
                        size_pt=header_pt if is_header else body_pt,
                        color=h_text if is_header else t_col,
                        bold=is_header,
                        font_cn=font_cn,
                        font_en=font_en,
                    )


# ==================== LaTeX -> MathML -> Native OMML ====================

_GREEK = {
    "alpha": "\u03B1", "beta": "\u03B2", "gamma": "\u03B3", "delta": "\u03B4",
    "epsilon": "\u03F5", "varepsilon": "\u03B5", "zeta": "\u03B6", "eta": "\u03B7",
    "theta": "\u03B8", "vartheta": "\u03D1", "iota": "\u03B9", "kappa": "\u03BA",
    "lambda": "\u03BB", "mu": "\u03BC", "nu": "\u03BD", "xi": "\u03BE",
    "pi": "\u03C0", "varpi": "\u03D6", "rho": "\u03C1", "varrho": "\u03F1",
    "sigma": "\u03C3", "varsigma": "\u03C2", "tau": "\u03C4", "upsilon": "\u03C5",
    "phi": "\u03D5", "varphi": "\u03C6", "chi": "\u03C7", "psi": "\u03C8", "omega": "\u03C9",
    "Gamma": "\u0393", "Delta": "\u0394", "Theta": "\u0398", "Lambda": "\u039B",
    "Xi": "\u039E", "Pi": "\u03A0", "Sigma": "\u03A3", "Upsilon": "\u03A5",
    "Phi": "\u03A6", "Psi": "\u03A8", "Omega": "\u03A9",
    "infty": "\u221E", "partial": "\u2202", "nabla": "\u2207", "ell": "\u2113",
    "hbar": "\u210F", "Re": "\u211C", "Im": "\u2111", "aleph": "\u2135",
}

_OPERATORS = {
    "times": "\u00D7", "cdot": "\u22C5", "div": "\u00F7", "pm": "\u00B1", "mp": "\u2213",
    "leq": "\u2264", "le": "\u2264", "geq": "\u2265", "ge": "\u2265",
    "neq": "\u2260", "ne": "\u2260", "approx": "\u2248", "equiv": "\u2261",
    "sim": "\u223C", "simeq": "\u2243", "cong": "\u2245", "propto": "\u221D",
    "ll": "\u226A", "gg": "\u226B",
    "forall": "\u2200", "exists": "\u2203", "neg": "\u00AC", "lnot": "\u00AC",
    "land": "\u2227", "wedge": "\u2227", "lor": "\u2228", "vee": "\u2228",
    "in": "\u2208", "notin": "\u2209", "ni": "\u220B", "emptyset": "\u2205", "varnothing": "\u2205",
    "subset": "\u2282", "subseteq": "\u2286", "supset": "\u2283", "supseteq": "\u2287",
    "cup": "\u222A", "cap": "\u2229", "setminus": "\u2216",
    "to": "\u2192", "rightarrow": "\u2192", "leftarrow": "\u2190", "leftrightarrow": "\u2194",
    "Rightarrow": "\u21D2", "Leftarrow": "\u21D0", "Leftrightarrow": "\u21D4",
    "implies": "\u21D2", "iff": "\u21D4", "mapsto": "\u21A6",
    "dots": "\u2026", "ldots": "\u2026", "cdots": "\u22EF", "vdots": "\u22EE", "ddots": "\u22F1",
    "circ": "\u2218", "bullet": "\u2022", "star": "\u22C6", "ast": "\u2217",
    "oplus": "\u2295", "otimes": "\u2297", "odot": "\u2299",
    "perp": "\u22A5", "parallel": "\u2225", "angle": "\u2220", "degree": "\u00B0",
    "prime": "\u2032", "mid": "|", "colon": ":", "Vert": "\u2016", "|": "\u2016",
    "langle": "\u27E8", "rangle": "\u27E9", "lceil": "\u2308", "rceil": "\u2309",
    "lfloor": "\u230A", "rfloor": "\u230B",
    "{": "{", "}": "}", "%": "%", "_": "_", "&": "&", "#": "#", "$": "$",
    ",": "\u2009", ";": "\u2005", ":": "\u2005", "!": "", " ": "\u00A0",
    "quad": "\u2001", "qquad": "\u2001\u2001",
}

_BIG_OPS = {
    "sum": "\u2211", "prod": "\u220F", "coprod": "\u2210",
    "int": "\u222B", "iint": "\u222C", "iiint": "\u222D", "oint": "\u222E",
    "bigcup": "\u22C3", "bigcap": "\u22C2", "bigoplus": "\u2A01", "bigotimes": "\u2A02",
    "bigvee": "\u22C1", "bigwedge": "\u22C0",
}

_NAMED_FUNCS = {
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
    "sinh", "cosh", "tanh", "log", "ln", "exp", "det", "dim", "ker", "hom",
    "deg", "gcd", "Pr", "arg", "max", "min", "sup", "inf", "lim", "limsup", "liminf",
    "softmax", "argmax", "argmin",
}

_UNDEROVER_FUNCS = {"lim", "limsup", "liminf", "max", "min", "sup", "inf", "argmax", "argmin"}

_ACCENTS = {
    "hat": "\u005E", "widehat": "\u005E",
    "bar": "\u00AF", "overline": "\u00AF",
    "tilde": "\u02DC", "widetilde": "\u02DC",
    "vec": "\u20D7", "dot": "\u02D9", "ddot": "\u00A8",
}

_FONT_VARIANTS = {
    "mathrm": "normal", "text": "normal", "textrm": "normal", "operatorname": "normal",
    "mathbf": "bold", "textbf": "bold", "boldsymbol": "bold-italic", "bm": "bold-italic",
    "mathit": "italic", "mathbb": "double-struck", "mathcal": "script", "mathsf": "sans-serif",
    "mathtt": "monospace",
}

_MATRIX_DELIMS = {
    "pmatrix": ("(", ")"),
    "bmatrix": ("[", "]"),
    "Bmatrix": ("{", "}"),
    "vmatrix": ("|", "|"),
    "Vmatrix": ("\u2016", "\u2016"),
    "matrix": ("", ""),
    "smallmatrix": ("", ""),
    "cases": ("{", ""),
    "aligned": ("", ""),
    "align": ("", ""),
    "align*": ("", ""),
    "array": ("", ""),
}

_TOKEN_RE = re.compile(
    r"\s*(?:"
    r"(\\[a-zA-Z]+|\\[^a-zA-Z\s])"
    r"|(\d+(?:\.\d+)?)"
    r"|([a-zA-Z])"
    r"|([{}^_&\[\]()|=+\-*/.,:;!<>?~'])"
    r"|(.)"
    r")"
)


def _ml(name: str, text: str | None = None, **attrib: str) -> etree._Element:
    el = etree.Element(f"{{{NS_MATHML}}}{name}", attrib)
    if text is not None:
        el.text = text
    return el


def _wrap_mrow(nodes: list[etree._Element]) -> etree._Element:
    if len(nodes) == 1:
        return nodes[0]
    row = _ml("mrow")
    for n in nodes:
        row.append(n)
    return row


class _LatexParser:
    def __init__(self, source: str):
        cleaned = source.strip()
        if cleaned.startswith("$$") and cleaned.endswith("$$") and len(cleaned) >= 4:
            cleaned = cleaned[2:-2].strip()
        elif cleaned.startswith("$") and cleaned.endswith("$") and len(cleaned) >= 2:
            cleaned = cleaned[1:-1].strip()
        self.source = cleaned
        # Each token is (kind, val, start_idx_in_source, end_idx_in_source)
        self.tokens: list[tuple[str, str, int, int]] = []
        pos = 0
        while pos < len(cleaned):
            m = _TOKEN_RE.match(cleaned, pos)
            if not m:
                break
            pos = m.end()
            if m.group(1):
                self.tokens.append(("cmd", m.group(1), m.start(1), m.end(1)))
            elif m.group(2):
                self.tokens.append(("num", m.group(2), m.start(2), m.end(2)))
            elif m.group(3):
                self.tokens.append(("id", m.group(3), m.start(3), m.end(3)))
            elif m.group(4):
                self.tokens.append(("sym", m.group(4), m.start(4), m.end(4)))
            elif m.group(5) and not m.group(5).isspace():
                self.tokens.append(("other", m.group(5), m.start(5), m.end(5)))
        self.pos = 0

    def peek(self) -> tuple[str, str] | None:
        if self.pos >= len(self.tokens):
            return None
        kind, val, _, _ = self.tokens[self.pos]
        return (kind, val)

    def pop(self) -> tuple[str, str] | None:
        if self.pos >= len(self.tokens):
            return None
        kind, val, _, _ = self.tokens[self.pos]
        self.pos += 1
        return (kind, val)

    def parse_sequence(self, stop_values: set[str] | None = None) -> list[etree._Element]:
        stop = stop_values or set()
        nodes: list[etree._Element] = []
        while (tok := self.peek()) is not None:
            kind, val = tok
            if val in stop:
                break
            if kind == "cmd" and val in {"\\right", "\\end"}:
                break
            if kind == "sym" and val == "}":
                break
            node = self.parse_atom_with_scripts()
            if node is not None:
                nodes.append(node)
        return nodes

    def parse_group_or_atom(self) -> etree._Element:
        tok = self.peek()
        if tok is None:
            return _ml("mrow")
        if tok == ("sym", "{"):
            self.pop()
            inner = self.parse_sequence({"}"})
            if self.peek() == ("sym", "}"):
                self.pop()
            return _wrap_mrow(inner)
        # In LaTeX, unbraced multi-digit tokens like \frac12 or x^12 consume one char per argument.
        if tok[0] == "num" and len(tok[1]) > 1:
            kind, val, start, end = self.tokens[self.pos]
            first, rest = val[0], val[1:]
            self.tokens[self.pos] = (kind, rest, start + 1, end)
            return _ml("mn", first)
        atom = self.parse_atom()
        return atom if atom is not None else _ml("mrow")

    def parse_raw_braced_text(self) -> str:
        if self.peek() != ("sym", "{"):
            tok = self.pop()
            return tok[1] if tok else ""
        _, _, open_start, open_end = self.tokens[self.pos]
        self.pos += 1
        depth = 1
        while self.pos < len(self.tokens):
            kind, val, tok_start, tok_end = self.tokens[self.pos]
            self.pos += 1
            if (kind, val) == ("sym", "{"):
                depth += 1
            elif (kind, val) == ("sym", "}"):
                depth -= 1
                if depth == 0:
                    raw = self.source[open_end:tok_start]
                    return re.sub(r"\\([{}_%&#$])", r"\1", raw)
        raise ValueError(f"Unclosed '{{' starting at position {open_start} in LaTeX expression")

    def parse_atom_with_scripts(self) -> etree._Element | None:
        base = self.parse_atom()
        if base is None:
            return None
        sub = None
        sup = None
        while (tok := self.peek()) is not None and tok[0] == "sym" and tok[1] in {"_", "^"}:
            self.pop()
            arg = self.parse_group_or_atom()
            if tok[1] == "_":
                sub = arg
            else:
                sup = arg
        if sub is None and sup is None:
            return base
        use_underover = (
            base.tag == f"{{{NS_MATHML}}}mo"
            and base.get("largeop") == "true"
            and base.text not in {"\u222B", "\u222C", "\u222D", "\u222E"}
        ) or (base.tag == f"{{{NS_MATHML}}}mi" and base.text in _UNDEROVER_FUNCS)
        if sub is not None and sup is not None:
            wrapper = _ml("munderover" if use_underover else "msubsup")
            wrapper.append(base)
            wrapper.append(sub)
            wrapper.append(sup)
            return wrapper
        if sub is not None:
            wrapper = _ml("munder" if use_underover else "msub")
            wrapper.append(base)
            wrapper.append(sub)
            return wrapper
        wrapper = _ml("mover" if use_underover else "msup")
        wrapper.append(base)
        wrapper.append(sup)
        return wrapper

    def parse_delimiter_token(self) -> str:
        tok = self.pop()
        if tok is None:
            return ""
        kind, val = tok
        if val == ".":
            return ""
        if kind == "cmd":
            name = val[1:]
            return _OPERATORS.get(name, name)
        return val

    def parse_atom(self) -> etree._Element | None:
        tok = self.pop()
        if tok is None:
            return None
        kind, val = tok
        if kind == "num":
            return _ml("mn", val)
        if kind == "id":
            return _ml("mi", val)
        if kind == "sym":
            if val == "{":
                inner = self.parse_sequence({"}"})
                if self.peek() == ("sym", "}"):
                    self.pop()
                return _wrap_mrow(inner)
            if val == "-":
                return _ml("mo", "\u2212")
            return _ml("mo", val)
        if kind == "other":
            return _ml("mtext", val)

        # Command token
        name = val[1:]
        if name in {"frac", "dfrac", "tfrac"}:
            num = self.parse_group_or_atom()
            den = self.parse_group_or_atom()
            el = _ml("mfrac")
            el.append(num)
            el.append(den)
            return el
        if name == "binom":
            num = self.parse_group_or_atom()
            den = self.parse_group_or_atom()
            frac = _ml("mfrac", linethickness="0")
            frac.append(num)
            frac.append(den)
            row = _ml("mrow")
            row.append(_ml("mo", "(", stretchy="true"))
            row.append(frac)
            row.append(_ml("mo", ")", stretchy="true"))
            return row
        if name == "sqrt":
            degree = None
            if self.peek() == ("sym", "["):
                self.pop()
                deg_nodes = self.parse_sequence({"]"})
                if self.peek() == ("sym", "]"):
                    self.pop()
                degree = _wrap_mrow(deg_nodes)
            body = self.parse_group_or_atom()
            if degree is not None:
                el = _ml("mroot")
                el.append(body)
                el.append(degree)
                return el
            el = _ml("msqrt")
            el.append(body)
            return el
        if name == "left":
            open_d = self.parse_delimiter_token()
            inner = self.parse_sequence()
            close_d = ""
            if self.peek() == ("cmd", "\\right"):
                self.pop()
                close_d = self.parse_delimiter_token()
            row = _ml("mrow")
            if open_d:
                row.append(_ml("mo", open_d, stretchy="true", fence="true"))
            row.extend(inner)
            if close_d:
                row.append(_ml("mo", close_d, stretchy="true", fence="true"))
            return row
        if name in {"bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "Biggl", "Biggr", "big", "Big"}:
            delim = self.parse_delimiter_token()
            return _ml("mo", delim, stretchy="true") if delim else None
        if name in {"displaystyle", "textstyle", "scriptstyle", "limits", "nolimits"}:
            return None
        if name in _ACCENTS:
            body = self.parse_group_or_atom()
            el = _ml("mover", accent="true")
            el.append(body)
            el.append(_ml("mo", _ACCENTS[name], stretchy="true" if name in {"widehat", "widetilde", "overline"} else "false"))
            return el
        if name == "underline":
            body = self.parse_group_or_atom()
            el = _ml("munder", accentunder="true")
            el.append(body)
            el.append(_ml("mo", "_", stretchy="true"))
            return el
        if name in _FONT_VARIANTS:
            variant = _FONT_VARIANTS[name]
            if name in {"text", "textrm", "textbf", "operatorname"}:
                txt = self.parse_raw_braced_text()
                el = _ml("mtext" if name != "operatorname" else "mi", txt, mathvariant=variant)
                return el
            inner = self.parse_group_or_atom()
            for leaf in inner.iter():
                if leaf.tag in {f"{{{NS_MATHML}}}mi", f"{{{NS_MATHML}}}mn"}:
                    leaf.set("mathvariant", variant)
            return inner
        if name == "begin":
            env = self.parse_raw_braced_text().strip()
            if env == "array" and self.peek() == ("sym", "{"):
                self.parse_raw_braced_text()
            rows: list[list[etree._Element]] = []
            current_row: list[etree._Element] = []
            closed = False
            while (t := self.peek()) is not None:
                if t == ("cmd", "\\end"):
                    self.pop()
                    end_env = self.parse_raw_braced_text().strip()
                    if end_env != env:
                        raise ValueError(f"Mismatched LaTeX environment: \\begin{{{env}}} closed by \\end{{{end_env}}}")
                    closed = True
                    break
                start_pos = self.pos
                cell_nodes = self.parse_sequence({"&", "\\\\"})
                current_row.append(_wrap_mrow(cell_nodes))
                nxt = self.peek()
                if nxt == ("sym", "&"):
                    self.pop()
                elif nxt == ("cmd", "\\\\"):
                    self.pop()
                    rows.append(current_row)
                    current_row = []
                elif nxt == ("cmd", "\\end"):
                    continue
                elif self.pos == start_pos:
                    raise ValueError(f"Unexpected token {nxt!r} inside \\begin{{{env}}} environment")
            if not closed:
                raise ValueError(f"Unclosed LaTeX environment: missing \\end{{{env}}}")
            if current_row:
                rows.append(current_row)
            mtable = _ml("mtable")
            for r in rows:
                mtr = _ml("mtr")
                for cell in r:
                    mtd = _ml("mtd")
                    mtd.append(cell)
                    mtr.append(mtd)
                mtable.append(mtr)
            open_d, close_d = _MATRIX_DELIMS.get(env, ("", ""))
            if open_d or close_d:
                row = _ml("mrow")
                if open_d:
                    row.append(_ml("mo", open_d, stretchy="true", fence="true"))
                row.append(mtable)
                if close_d:
                    row.append(_ml("mo", close_d, stretchy="true", fence="true"))
                return row
            return mtable
        if name in _BIG_OPS:
            return _ml("mo", _BIG_OPS[name], largeop="true", movablelimits="true")
        if name in _NAMED_FUNCS:
            return _ml("mi", name, mathvariant="normal")
        if name in _GREEK:
            return _ml("mi", _GREEK[name])
        if name in _OPERATORS:
            sym = _OPERATORS[name]
            return _ml("mo", sym) if sym else None
        return _ml("mi", name, mathvariant="normal")


def latex_to_mathml(latex: str) -> etree._Element:
    """Convert a LaTeX math expression into a Presentation MathML <math> element."""
    parser = _LatexParser(latex)
    nodes = parser.parse_sequence()
    root = etree.Element(f"{{{NS_MATHML}}}math", nsmap={None: NS_MATHML}, display="block")
    row = _ml("mrow")
    for n in nodes:
        row.append(n)
    root.append(row)
    return root


@lru_cache(maxsize=1)
def find_mml2omml_xsl() -> Path | None:
    """Locate Microsoft Office's official MML2OMML.XSL stylesheet on Windows."""
    candidates = [
        Path(base) / sub / "MML2OMML.XSL"
        for base in (
            os.environ.get("ProgramFiles", r"C:\Program Files"),
            os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
        )
        for sub in (
            r"Microsoft Office\root\Office16",
            r"Microsoft Office\Office16",
            r"Microsoft Office\root\Office15",
            r"Microsoft Office\Office15",
            r"Microsoft Office\Office14",
        )
    ]
    for path in candidates:
        if path.is_file():
            return path
    return None


@lru_cache(maxsize=1)
def _mml2omml_transform() -> etree.XSLT | None:
    xsl = find_mml2omml_xsl()
    if xsl is None:
        return None
    doc = etree.parse(str(xsl))
    return etree.XSLT(doc)


def _m(local: str, **attribs: str) -> etree._Element:
    el = etree.Element(f"{{{NS_M}}}{local}")
    for k, v in attribs.items():
        el.set(f"{{{NS_M}}}{k}", v)
    return el


def _mathml_node_to_omml(node: etree._Element) -> list[etree._Element]:
    """Pure-Python fallback converter from Presentation MathML to OMML."""
    local = etree.QName(node).localname
    if local in {"math", "mrow", "mstyle", "mpadded"}:
        out: list[etree._Element] = []
        for ch in node:
            out.extend(_mathml_node_to_omml(ch))
        return out
    if local in {"mi", "mn", "mo", "mtext"}:
        text = node.text or ""
        if not text:
            return []
        r = _m("r")
        rpr = _m("rPr")
        variant = node.get("mathvariant", "")
        if variant in {"double-struck", "script", "sans-serif", "monospace"}:
            rpr.append(_m("scr", val=variant))
            rpr.append(_m("sty", val="p"))
        elif local in {"mn", "mo", "mtext"} or variant == "normal":
            rpr.append(_m("sty", val="p"))
        elif variant == "bold":
            rpr.append(_m("sty", val="b"))
        elif variant == "bold-italic":
            rpr.append(_m("sty", val="bi"))
        if len(rpr):
            r.append(rpr)
        t = _m("t")
        t.text = text
        r.append(t)
        return [r]
    if local == "mfrac":
        kids = list(node)
        f = _m("f")
        fpr = _m("fPr")
        fpr.append(_m("type", val="noBar" if node.get("linethickness") == "0" else "bar"))
        f.append(fpr)
        num = _m("num")
        den = _m("den")
        if len(kids) >= 1:
            num.extend(_mathml_node_to_omml(kids[0]))
        if len(kids) >= 2:
            den.extend(_mathml_node_to_omml(kids[1]))
        f.append(num)
        f.append(den)
        return [f]
    if local in {"msqrt", "mroot"}:
        kids = list(node)
        rad = _m("rad")
        rpr = _m("radPr")
        has_deg = local == "mroot" and len(kids) >= 2
        rpr.append(_m("degHide", val="0" if has_deg else "1"))
        rad.append(rpr)
        deg = _m("deg")
        if has_deg:
            deg.extend(_mathml_node_to_omml(kids[1]))
        rad.append(deg)
        e = _m("e")
        if kids:
            e.extend(_mathml_node_to_omml(kids[0]))
        rad.append(e)
        return [rad]
    if local in {"msub", "msup", "msubsup", "munder", "mover", "munderover"}:
        kids = list(node)
        if not kids:
            return []
        if local in {"msub", "munder"} and len(kids) >= 2:
            el = _m("limLow" if local == "munder" else "sSub")
            e = _m("e")
            e.extend(_mathml_node_to_omml(kids[0]))
            sub = _m("lim" if local == "munder" else "sub")
            sub.extend(_mathml_node_to_omml(kids[1]))
            el.extend([e, sub])
            return [el]
        if local in {"msup", "mover"} and len(kids) >= 2:
            if local == "mover" and node.get("accent") == "true":
                acc = _m("acc")
                apr = _m("accPr")
                apr.append(_m("chr", val=(kids[1].text or "\u005E")))
                acc.append(apr)
                e = _m("e")
                e.extend(_mathml_node_to_omml(kids[0]))
                acc.append(e)
                return [acc]
            el = _m("limUpp" if local == "mover" else "sSup")
            e = _m("e")
            e.extend(_mathml_node_to_omml(kids[0]))
            sup = _m("lim" if local == "mover" else "sup")
            sup.extend(_mathml_node_to_omml(kids[1]))
            el.extend([e, sup])
            return [el]
        if len(kids) >= 3:
            el = _m("sSubSup")
            e = _m("e")
            e.extend(_mathml_node_to_omml(kids[0]))
            sub = _m("sub")
            sub.extend(_mathml_node_to_omml(kids[1]))
            sup = _m("sup")
            sup.extend(_mathml_node_to_omml(kids[2]))
            el.extend([e, sub, sup])
            return [el]
    if local == "mtable":
        mat = _m("m")
        for mtr in node:
            mr = _m("mr")
            for mtd in mtr:
                e = _m("e")
                for ch in mtd:
                    e.extend(_mathml_node_to_omml(ch))
                mr.append(e)
            mat.append(mr)
        return [mat]
    out = []
    for ch in node:
        out.extend(_mathml_node_to_omml(ch))
    return out


def _normalize_omml_for_powerpoint(
    omath: etree._Element,
    *,
    sz_hundredths: int,
    color_hex: str,
    font_math: str,
) -> etree._Element:
    """Replace WordprocessingML <w:rPr> with PowerPoint DrawingML <a:rPr> on all <m:r>."""
    # Strip any WordprocessingML properties emitted by Office's MML2OMML.XSL
    for w_node in list(omath.iter()):
        if isinstance(w_node.tag, str) and w_node.tag.startswith(f"{{{NS_W}}}"):
            parent = w_node.getparent()
            if parent is not None:
                parent.remove(w_node)

    # Ensure every <m:r> has DrawingML <a:rPr> and preserved whitespace on <m:t>
    for r in omath.iter(f"{{{NS_M}}}r"):
        for old_a in list(r.findall(f"{{{NS_A}}}rPr")):
            r.remove(old_a)
        a_rpr = etree.Element(f"{{{NS_A}}}rPr", lang="en-US", sz=str(sz_hundredths), dirty="0")
        fill = etree.SubElement(a_rpr, f"{{{NS_A}}}solidFill")
        etree.SubElement(fill, f"{{{NS_A}}}srgbClr", val=color_hex)
        etree.SubElement(a_rpr, f"{{{NS_A}}}latin", typeface=font_math)
        etree.SubElement(a_rpr, f"{{{NS_A}}}ea", typeface=font_math)
        etree.SubElement(a_rpr, f"{{{NS_A}}}cs", typeface=font_math)
        m_rpr = r.find(f"{{{NS_M}}}rPr")
        insert_at = list(r).index(m_rpr) + 1 if m_rpr is not None else 0
        r.insert(insert_at, a_rpr)
        for t in r.findall(f"{{{NS_M}}}t"):
            if t.text and (t.text[0].isspace() or t.text[-1].isspace()):
                t.set(XML_SPACE, "preserve")

    # Ensure required OMML children exist (defensive against strict Open2007)
    for rad in omath.iter(f"{{{NS_M}}}rad"):
        if rad.find(f"{{{NS_M}}}deg") is None:
            e = rad.find(f"{{{NS_M}}}e")
            idx = list(rad).index(e) if e is not None else len(rad)
            rad.insert(idx, _m("deg"))
    for nary in omath.iter(f"{{{NS_M}}}nary"):
        if nary.find(f"{{{NS_M}}}sub") is None:
            e = nary.find(f"{{{NS_M}}}e")
            idx = list(nary).index(e) if e is not None else len(nary)
            nary.insert(idx, _m("sub"))
        if nary.find(f"{{{NS_M}}}sup") is None:
            e = nary.find(f"{{{NS_M}}}e")
            idx = list(nary).index(e) if e is not None else len(nary)
            nary.insert(idx, _m("sup"))
    return omath


def _estimate_omml_units(node: etree._Element) -> float:
    """Roughly estimate horizontal width in em-units for auto-fitting equation font size."""
    local = etree.QName(node).localname
    if local == "t":
        return len(node.text or "") * 0.62
    if local == "f":
        num = node.find(f"{{{NS_M}}}num")
        den = node.find(f"{{{NS_M}}}den")
        return max(
            _estimate_omml_units(num) if num is not None else 0.6,
            _estimate_omml_units(den) if den is not None else 0.6,
        ) + 0.45
    if local in {"sSub", "sSup", "sSubSup"}:
        e = node.find(f"{{{NS_M}}}e")
        sub = node.find(f"{{{NS_M}}}sub")
        sup = node.find(f"{{{NS_M}}}sup")
        base_w = _estimate_omml_units(e) if e is not None else 0.5
        scr_w = max(
            _estimate_omml_units(sub) * 0.72 if sub is not None else 0.0,
            _estimate_omml_units(sup) * 0.72 if sup is not None else 0.0,
        )
        return base_w + scr_w
    if local == "nary":
        sub = node.find(f"{{{NS_M}}}sub")
        sup = node.find(f"{{{NS_M}}}sup")
        e = node.find(f"{{{NS_M}}}e")
        lim_w = max(
            _estimate_omml_units(sub) * 0.72 if sub is not None else 0.0,
            _estimate_omml_units(sup) * 0.72 if sup is not None else 0.0,
            1.2,
        )
        return lim_w + (_estimate_omml_units(e) if e is not None else 0.0) + 0.3
    if local == "rad":
        e = node.find(f"{{{NS_M}}}e")
        return (_estimate_omml_units(e) if e is not None else 0.5) + 0.9
    if local == "d":
        return sum(_estimate_omml_units(ch) for ch in node if etree.QName(ch).localname == "e") + 0.9
    if local == "m":
        col_widths: list[float] = []
        for mr in node.findall(f"{{{NS_M}}}mr"):
            for i, e in enumerate(mr.findall(f"{{{NS_M}}}e")):
                w = _estimate_omml_units(e) + 0.6
                if i >= len(col_widths):
                    col_widths.append(w)
                else:
                    col_widths[i] = max(col_widths[i], w)
        return sum(col_widths)
    if local.endswith("Pr"):
        return 0.0
    return sum(_estimate_omml_units(ch) for ch in node if isinstance(ch.tag, str))


def latex_to_omml(
    latex: str,
    *,
    font_size_pt: float = 16.0,
    color: str | tuple[int, int, int] | RGBColor = "#1F2937",
    font_math: str = DEFAULT_FONT_MATH,
) -> etree._Element:
    """Convert a LaTeX math string into a PowerPoint-ready <m:oMath> element."""
    mathml = latex_to_mathml(latex)
    transform = _mml2omml_transform()
    omath: etree._Element | None = None
    if transform is not None:
        result = transform(mathml)
        root = result.getroot()
        if root is not None:
            if root.tag == f"{{{NS_M}}}oMath":
                omath = deepcopy(root)
            else:
                found = root.find(f".//{{{NS_M}}}oMath")
                if found is not None:
                    omath = deepcopy(found)
    if omath is None:
        omath = etree.Element(f"{{{NS_M}}}oMath", nsmap={"m": NS_M, "a": NS_A})
        omath.extend(_mathml_node_to_omml(mathml))

    return _normalize_omml_for_powerpoint(
        omath,
        sz_hundredths=int(round(font_size_pt * 100)),
        color_hex=rgb_hex(color),
        font_math=font_math,
    )


def add_omml_equation(
    slide,
    latex: str,
    left_in: float,
    top_in: float,
    width_in: float,
    height_in: float,
    *,
    font_size_pt: float = 16.0,
    min_font_size_pt: float = 10.5,
    color: str | tuple[int, int, int] | RGBColor = "#1F2937",
    align: PP_ALIGN = PP_ALIGN.CENTER,
    font_math: str = DEFAULT_FONT_MATH,
    auto_fit_width: bool = True,
    name: str | None = None,
):
    """Insert a native PowerPoint-editable OMML equation from a LaTeX string."""
    omath = latex_to_omml(latex, font_size_pt=font_size_pt, color=color, font_math=font_math)
    effective_pt = font_size_pt
    if auto_fit_width and width_in > 0:
        units = max(1.0, _estimate_omml_units(omath))
        usable_pt = max(36.0, (width_in - 0.14) * 72.0)
        estimated_pt = units * font_size_pt
        if estimated_pt > usable_pt:
            effective_pt = max(min_font_size_pt, round(usable_pt / units, 1))
            omath = latex_to_omml(latex, font_size_pt=effective_pt, color=color, font_math=font_math)

    sz_hundredths = int(round(effective_pt * 100))
    box = slide.shapes.add_textbox(Inches(left_in), Inches(top_in), Inches(width_in), Inches(height_in))
    no_shadow(box)
    if name:
        box.name = name
    tf = box.text_frame
    tf.word_wrap = False
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.05)
    tf.margin_right = Inches(0.05)
    tf.margin_top = Inches(0.03)
    tf.margin_bottom = Inches(0.03)

    p = tf.paragraphs[0]
    p.clear()
    p.alignment = align

    jc_map = {PP_ALIGN.LEFT: "left", PP_ALIGN.RIGHT: "right", PP_ALIGN.CENTER: "center"}
    ac = etree.Element(f"{{{NS_MC}}}AlternateContent", nsmap={"mc": NS_MC, "a14": NS_A14, "m": NS_M, "a": NS_A})
    choice = etree.SubElement(ac, f"{{{NS_MC}}}Choice", Requires="a14")
    a14_m = etree.SubElement(choice, f"{{{NS_A14}}}m")
    omath_para = etree.SubElement(a14_m, f"{{{NS_M}}}oMathPara")
    omath_para_pr = etree.SubElement(omath_para, f"{{{NS_M}}}oMathParaPr")
    jc = etree.SubElement(omath_para_pr, f"{{{NS_M}}}jc")
    jc.set(f"{{{NS_M}}}val", jc_map.get(align, "center"))
    omath_para.append(omath)

    fallback = etree.SubElement(ac, f"{{{NS_MC}}}Fallback")
    fb_run = etree.SubElement(fallback, f"{{{NS_A}}}r")
    fb_rpr = etree.SubElement(fb_run, f"{{{NS_A}}}rPr", lang="en-US", sz=str(sz_hundredths), dirty="0")
    fb_fill = etree.SubElement(fb_rpr, f"{{{NS_A}}}solidFill")
    etree.SubElement(fb_fill, f"{{{NS_A}}}srgbClr", val=rgb_hex(color))
    etree.SubElement(fb_rpr, f"{{{NS_A}}}latin", typeface=font_math)
    etree.SubElement(fb_rpr, f"{{{NS_A}}}ea", typeface=font_math)
    etree.SubElement(fb_rpr, f"{{{NS_A}}}cs", typeface=font_math)
    fb_t = etree.SubElement(fb_run, f"{{{NS_A}}}t")
    fb_t.text = latex.strip()

    end_rpr = p._p.find(f"{{{NS_A}}}endParaRPr")
    if end_rpr is not None:
        end_rpr.set("sz", str(sz_hundredths))
        p._p.insert(list(p._p).index(end_rpr), ac)
    else:
        p._p.append(ac)
        etree.SubElement(p._p, f"{{{NS_A}}}endParaRPr", lang="en-US", sz=str(sz_hundredths))
    return box
