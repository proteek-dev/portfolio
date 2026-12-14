#!/usr/bin/env python3
"""Build the browser search index for the Ask Me guide from the knowledge base.

Reads knowledge/kb.md (the long version of the CV) and knowledge/approved.md
(answers Proteek has approved), splits them into chunks by heading, and writes
assets/ai/kb-index.json:

    {version, builtAt, chunks: [{id, title, path, text, kind, hash}],
     skills: [{skill, tier, source}], boundaries: [...], contact: {email}}

hash is the first 16 hex digits of the SHA-256 of what gets embedded: the
chunk's title, a newline, then its text.

With --embed it then runs tools/embed_chunks.mjs (Node 18 or later), which
embeds each chunk with the vendored all-MiniLM-L6-v2 model and writes
assets/ai/kb-embeddings.json. Vectors whose hash still matches are reused.

What never reaches the index: the "How to use this document" section, the
byline under the title, italic-only lines (gaps and notes to self), "To add"
placeholders, and the "Skills this shows" tables (they go to skills instead).

builtAt is the date of the HEAD commit, not the clock. --check ignores it, since
committing the index moves HEAD.

Usage:
    python3 tools/build_kb.py                  write the index
    python3 tools/build_kb.py --check          exit 1 with a summary if the index would change
    python3 tools/build_kb.py --allow-drafts   build even with [Draft], [Assumed] or [Check] markers, stripping them
    python3 tools/build_kb.py --embed          also refresh assets/ai/kb-embeddings.json

--check also exits 1 when kb-embeddings.json exists and any vector is missing,
stale (hash differs) or left over from a removed chunk.

Standard library only (plus Node for --embed).
"""
import hashlib
import html
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = [("knowledge/kb.md", "kb"), ("knowledge/approved.md", "approved")]
OUT = ROOT / "assets/ai/kb-index.json"
EMBEDDINGS = ROOT / "assets/ai/kb-embeddings.json"
EMBED_SCRIPT = ROOT / "tools/embed_chunks.mjs"
MODEL = "all-MiniLM-L6-v2"
VERSION = 1
LIMIT = 900

SKIP_SECTIONS = {"How to use this document"}
BOUNDARY_SECTION = "Things the AI must not answer"
BULLET_SECTIONS = ("How I work", "Opinions")
WORK_SECTION = "Work projects"
SKILLS_HEADING = "Skills this shows"
TIERS = {
    "i'm strong in this": "strong",
    "i've worked with this": "worked",
    "i've worked with it briefly": "briefly",
}

HEADING = re.compile(r"^(#{1,3})\s+(.*?)\s*$")
BYLINE = re.compile(r"^\w{3} \d{1,2}, \d{4} · @\w+$")
ESCAPE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!|])")
ITALIC_LINE = re.compile(r"^\*(?!\*).*(?<!\*)\*$")
TO_ADD = re.compile(r"\s*(\*To add\b[^*]*\*|(?<=[.:])\s*To add\.)")
LABEL_ONLY = re.compile(r"^\*\*[^*]+\*\*[.:]?$")
BOLD_BULLET = re.compile(r"^- \*\*(.+?):?\*\*:?\s*(.*)$")
MARKERS = ("Draft", "Assumed", "Check")
MARKER = re.compile(r"\s*\[(" + "|".join(MARKERS) + r")\b[^\]]*\]")
SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[A-Z\"(])")
BOLD = re.compile(r"\*\*(.+?)\*\*")
ITALIC = re.compile(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])")


class Fail(Exception):
    pass


def clean(s):
    """Unescape markdown and HTML entities, trim trailing space."""
    return html.unescape(ESCAPE.sub(r"\1", s)).rstrip()


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ---------- parsing ----------

def blocks(rel):
    """Yield (section, subsection, [(lineno, line)]) for every ## and ### block.

    Everything before the first ## (title, byline, file description) is dropped.
    """
    section = sub = None
    body = []
    for n, raw in enumerate((ROOT / rel).read_text(encoding="utf-8").splitlines(), 1):
        m = HEADING.match(raw)
        if m and len(m.group(1)) > 1:
            if section:
                yield section, sub, body
            if len(m.group(1)) == 2:
                section, sub = clean(m.group(2)), None
            else:
                sub = clean(m.group(2))
            body = []
        elif section:
            body.append((n, clean(raw)))
    if section:
        yield section, sub, body


def runs(lines):
    """Group lines into ('line', (n, s)) items and ('table', [(n, s), ...]) runs."""
    out = []
    for n, s in lines:
        if s.startswith("|"):
            if out and out[-1][0] == "table":
                out[-1][1].append((n, s))
            else:
                out.append(("table", [(n, s)]))
        else:
            out.append(("line", (n, s)))
    return out


def cells(row):
    return [c.strip() for c in row.strip().strip("|").split("|")]


def tidy(lines, rel, source, skills):
    """Drop gaps and placeholders, pull out skills tables, flatten other tables to list items."""
    out = []
    for kind, item in runs(lines):
        if kind == "table":
            head, rows = cells(item[0][1]), [(n, cells(s)) for n, s in item[2:]]
            if head[:2] == ["Skill", "How strong"]:
                for n, row in rows:
                    tier = TIERS.get(row[1].lower())
                    if not tier:
                        raise Fail(f"{rel}:{n}: unknown skill tier {row[1]!r}")
                    skills.append({"skill": row[0], "tier": tier, "source": source})
                # The "**Skills this shows.**" label above the table goes with it
                while out and (not out[-1][1] or out[-1][1].strip("*.: ") == SKILLS_HEADING):
                    out.pop()
                continue
            out += [(n, "- " + "; ".join(f"{h}: {c}" for h, c in zip(head, row))) for n, row in rows]
            continue
        n, s = item
        if BYLINE.match(s) or ITALIC_LINE.match(s):
            continue
        stripped = TO_ADD.sub("", s)
        if stripped != s and (not stripped.strip() or LABEL_ONLY.match(stripped.strip())):
            continue
        out.append((n, stripped))
    return out


def markers(lines, rel, heading, allow, found):
    """Strip [Draft], [Assumed] and [Check] markers when allowed; otherwise record each in found by type."""
    if allow:
        return [(n, MARKER.sub("", s)) for n, s in lines]
    for n, s in lines:
        for kind in dict.fromkeys(m.group(1) for m in MARKER.finditer(s)):
            found[kind].append(f"{rel}:{n} [{heading}] {s[:90]}")
    return lines


# ---------- chunking ----------

def pack(items, sep):
    out = []
    for it in items:
        if out and len(out[-1]) + len(sep) + len(it) <= LIMIT:
            out[-1] += sep + it
        else:
            out.append(it)
    return out


def split_unit(text):
    """Fit a paragraph under LIMIT: split by line (list items) first, then by sentence."""
    if len(text) <= LIMIT:
        return [text]
    if "\n" in text:
        return pack([p for line in text.split("\n") for p in split_unit(line)], "\n")
    return pack(SENTENCE.split(text), " ")


def split_text(lines):
    paras, cur = [], []
    for _, s in lines + [(0, "")]:
        if s.strip():
            cur.append(s)
        elif cur:
            paras.append("\n".join(cur))
            cur = []
    return pack([p for para in paras for p in split_unit(para)], "\n\n")


def emit(chunks, kind, title, path, parts):
    # Every part of a long chunk keeps the same title and path; ids get -2, -3...
    # Bold and italic markers are dropped so the browser gets plain text; links stay as markdown
    base = slug(("approved " if kind == "approved" else "") + " ".join(path))
    for i, text in enumerate(parts, 1):
        chunks.append({"id": base if i == 1 else f"{base}-{i}", "title": title,
                       "path": path, "text": ITALIC.sub(r"\1", BOLD.sub(r"\1", text)), "kind": kind})


def build(allow_drafts):
    chunks, skills, boundaries = [], [], []
    found = {kind: [] for kind in MARKERS}
    raw = []
    for rel, kind in SOURCES:
        if not (ROOT / rel).exists():
            raise Fail(f"missing {rel}")
        raw += [(rel, kind, sec, sub, body) for sec, sub, body in blocks(rel)]

    # A subsection that repeats across sections ("The problem") needs its section in the title
    homes = {}
    for _, _, sec, sub, _ in raw:
        homes.setdefault(sub, set()).add(sec)

    for rel, kind, sec, sub, body in raw:
        if sec in SKIP_SECTIONS:
            continue
        if sec == BOUNDARY_SECTION:
            boundaries += [s[2:].strip() for _, s in body
                           if s.startswith("- ") and not ITALIC_LINE.match(s[2:].strip())]
            continue
        path = [sec] + ([sub] if sub else [])
        source = sub if sec == WORK_SECTION and sub else sec
        if sec == WORK_SECTION and not sub:
            continue  # The section intro is a note to the author
        lines = markers(tidy(body, rel, source, skills), rel, " > ".join(path), allow_drafts, found)

        if sec.startswith(BULLET_SECTIONS) and not sub:
            # Each bold-labelled bullet is its own chunk; the section intro is a note to the author
            for _, s in lines:
                m = BOLD_BULLET.match(s)
                if m and m.group(2).strip():
                    emit(chunks, kind, m.group(1), [sec, m.group(1)], split_unit(m.group(2).strip()))
            continue

        parts = split_text(lines)
        if not parts:
            continue
        if sub is None:
            title = sec
        elif len(homes[sub]) > 1:
            title = f"{sec}: {sub}"
        else:
            title = sub
        emit(chunks, kind, title, path, parts)

    if any(found.values()):
        raise Fail("\n".join(f"[{kind}] markers found ({len(hits)}):\n  " + "\n  ".join(hits)
                             for kind, hits in found.items() if hits)
                   + "\nReview them, or build with --allow-drafts.")
    ids = [c["id"] for c in chunks]
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        raise Fail("duplicate chunk ids: " + ", ".join(dupes))
    return chunks, skills, boundaries


def embed_input(chunk):
    return chunk["title"] + "\n" + chunk["text"]


def chunk_hash(chunk):
    return hashlib.sha256(embed_input(chunk).encode("utf-8")).hexdigest()[:16]


def built_at():
    try:
        r = subprocess.run(["git", "log", "-1", "--format=%cI", "HEAD"], cwd=ROOT,
                           capture_output=True, text=True, check=True)
        return r.stdout.strip() or None
    except (OSError, subprocess.CalledProcessError):
        return None


# ---------- output ----------

def summary(old, new):
    out = []
    oc = {c["id"]: c for c in old.get("chunks", [])}
    nc = {c["id"]: c for c in new["chunks"]}
    for label, ids in [("added", nc.keys() - oc.keys()), ("removed", oc.keys() - nc.keys()),
                       ("changed", {i for i in nc.keys() & oc.keys() if nc[i] != oc[i]})]:
        if ids:
            out.append(f"  chunks {label} ({len(ids)}): " + ", ".join(sorted(ids)[:8])
                       + (" ..." if len(ids) > 8 else ""))
    if not out and list(oc) != list(nc):
        out.append("  chunk order changed")
    for key in ("skills", "boundaries", "contact", "version"):
        if old.get(key) != new[key]:
            out.append(f"  {key} changed" + (f" (now {len(new[key])})" if isinstance(new[key], list) else ""))
    return out


def stale_vectors(chunks):
    """Problems with kb-embeddings.json against these chunks; [] when it matches or doesn't exist."""
    if not EMBEDDINGS.exists():
        return []
    data = json.loads(EMBEDDINGS.read_text(encoding="utf-8"))
    if data.get("model") != MODEL:
        return [f"  model is {data.get('model')!r}, expected {MODEL!r}"]
    vectors = data.get("vectors", {})
    want = {c["id"]: c["hash"] for c in chunks}
    out = []
    for label, ids in [("missing", want.keys() - vectors.keys()),
                       ("stale", {i for i in want.keys() & vectors.keys() if vectors[i].get("hash") != want[i]}),
                       ("left over", vectors.keys() - want.keys())]:
        if ids:
            out.append(f"  vectors {label} ({len(ids)}): " + ", ".join(sorted(ids)[:8])
                       + (" ..." if len(ids) > 8 else ""))
    return out


def embed(chunks):
    payload = {"out": str(EMBEDDINGS), "model": MODEL,
               "chunks": [{"id": c["id"], "hash": c["hash"], "input": embed_input(c)} for c in chunks]}
    try:
        subprocess.run(["node", str(EMBED_SCRIPT)], cwd=ROOT, input=json.dumps(payload),
                       text=True, check=True)
    except FileNotFoundError:
        raise Fail("--embed needs Node 18 or later on the PATH")
    except subprocess.CalledProcessError as e:
        raise Fail(f"tools/embed_chunks.mjs failed (exit {e.returncode})")


def main():
    args = sys.argv[1:]
    check = "--check" in args
    try:
        chunks, skills, boundaries = build("--allow-drafts" in args)
    except Fail as e:
        print(e, file=sys.stderr)
        sys.exit(1)
    for c in chunks:
        c["hash"] = chunk_hash(c)
    P = json.loads((ROOT / "data/profile.json").read_text(encoding="utf-8"))
    new = {"version": VERSION, "builtAt": built_at(), "chunks": chunks, "skills": skills,
           "boundaries": boundaries, "contact": {"email": P["contact"]["email"]}}

    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    same = ({k: v for k, v in old.items() if k != "builtAt"}
            == {k: v for k, v in new.items() if k != "builtAt"})
    rel = OUT.relative_to(ROOT).as_posix()
    erel = EMBEDDINGS.relative_to(ROOT).as_posix()
    if check:
        ok = True
        if same:
            print(f"{rel} is up to date.")
        else:
            ok = False
            print(f"{rel} is out of date:" if old else f"{rel} is missing.")
            print("\n".join(summary(old, new)))
            print("Run: python3 tools/build_kb.py")
        stale = stale_vectors(chunks)
        if stale:
            ok = False
            print(f"{erel} does not match the chunks:")
            print("\n".join(stale))
            print("Run: python3 tools/build_kb.py --embed")
        elif EMBEDDINGS.exists():
            print(f"{erel} is up to date.")
        else:
            print(f"{erel} not built (optional).")
        if not ok:
            sys.exit(1)
        return
    if same:
        print("No changes.")
    else:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(new, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Updated: {rel} ({len(chunks)} chunks, {len(skills)} skills, {len(boundaries)} boundaries)")
    if "--embed" in args:
        try:
            embed(chunks)
        except Fail as e:
            print(e, file=sys.stderr)
            sys.exit(1)
    elif stale_vectors(chunks):
        print(f"Warning: {erel} is stale. Run: python3 tools/build_kb.py --embed")


if __name__ == "__main__":
    main()
