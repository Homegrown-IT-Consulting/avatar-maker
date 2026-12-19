#!/usr/bin/env python3
"""Release helper shared by all Homegrown IT tool repos (stdlib only).

    python3 scripts/release.py check [--tag vX.Y.Z]   consistency of VERSION, CHANGELOG, tool file
    python3 scripts/release.py bump  patch|minor|major|X.Y.Z|current
                                                       roll '## Unreleased' into a dated version,
                                                       write VERSION, stamp the tool file(s)
    python3 scripts/release.py stamp                  re-stamp version/date into the tool file(s)
    python3 scripts/release.py notes [--version X]    release notes (markdown) on stdout
    python3 scripts/release.py package --out DIR      release assets: <slug>-vX.Y.Z.html, LICENSE.txt, SHA256SUMS.txt
    python3 scripts/release.py info                   print name / version / date (key=value lines)

Landing builders import it:  from release import project, changelog_html   (see landing/src/build.py)

Files (repo root):
  tool.json     {"name","slug","tool_file","stamp":[files],"license","landing_url","pages_project",
                 "paid": true|false}
  VERSION       X.Y.Z
  CHANGELOG.md  '## Unreleased' (optional) then '## X.Y.Z — YYYY-MM-DD', each with '### nl' / '### en' / '### de'
                bullet lists ('- text'). nl and en are required; de falls back to en.

Stamping: in the tool file(s) every element carrying  data-hg-version  gets the version as text and every
element carrying  data-hg-date  gets the date; <meta name="version"> and <meta name="release-date"> are
set too.  check fails when a marker is missing or out of date.
"""
import argparse, datetime, hashlib, html, json, pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
BLOCK = re.compile(r"^## (Unreleased|\d+\.\d+\.\d+)(?: — (\d{4}-\d{2}-\d{2}))?[ \t]*$", re.M)
LANGS = ("nl", "en", "de")


def die(msg):
    sys.exit(f"release.py: {msg}")


def project():
    cfg = json.loads((ROOT / "tool.json").read_text(encoding="utf-8"))
    cfg["version"] = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    return cfg


def parse_changelog():
    """-> list of {'version','date','nl':[..],'en':[..],'de':[..]} newest first ('Unreleased' has date None)."""
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    marks = list(BLOCK.finditer(text))
    out = []
    for i, m in enumerate(marks):
        body = text[m.end(): marks[i + 1].start() if i + 1 < len(marks) else len(text)]
        entry = {"version": m.group(1), "date": m.group(2)}
        for lang in LANGS:
            sec = re.search(rf"^### {lang}[ \t]*$(.*?)(?=^### |\Z)", body, re.M | re.S)
            entry[lang] = [l[2:].strip() for l in (sec.group(1) if sec else "").splitlines() if l.startswith("- ")]
        entry["de"] = entry["de"] or entry["en"]
        out.append(entry)
    return out


def released(entries):
    return [e for e in entries if e["version"] != "Unreleased"]


def latest():
    rel = released(parse_changelog())
    if not rel:
        die("CHANGELOG.md has no released version block")
    return rel[0]


def inline_md(s):
    """Escape and render `code` spans; nothing else."""
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", html.escape(s, quote=False))


def changelog_html(lang, limit_open=1):
    """HTML for the landing 'changelog' section body: newest version open, older ones in <details>."""
    parts = []
    for i, e in enumerate(released(parse_changelog())):
        items = "".join(f"<li>{inline_md(x)}</li>" for x in e[lang])
        head = f'<span class="cl-ver">v{e["version"]}</span> <time datetime="{e["date"]}">{e["date"]}</time>'
        if i < limit_open:
            parts.append(f'<article class="cl-entry"><h3>{head}</h3><ul>{items}</ul></article>')
        else:
            parts.append(f'<details class="cl-entry"><summary>{head}</summary><ul>{items}</ul></details>')
    return "\n".join(parts)


# ----------------------------------------------------------------- stamping
def _stamp_text(text, version, date):
    n = 0

    def el(attr, value):
        nonlocal text, n
        pat = re.compile(rf"(<(\w+)\b[^>]*\b{attr}\b[^>]*>)([^<]*)(</\2>)")
        text, k = pat.subn(lambda m: m.group(1) + value + m.group(4), text)
        n += k

    el("data-hg-version", version)
    el("data-hg-date", date)
    text, a = re.subn(r'(<meta name="version" content=")[^"]*(")', rf"\g<1>{version}\2", text)
    text, b = re.subn(r'(<meta name="release-date" content=")[^"]*(")', rf"\g<1>{date}\2", text)
    return text, n, a, b


def stamp(version, date, write=True):
    cfg = project()
    problems = []
    for f in cfg.get("stamp", []):
        p = ROOT / f
        old = p.read_text(encoding="utf-8")
        new, n, a, b = _stamp_text(old, version, date)
        if n < 2 or not a or not b:
            problems.append(f"{f}: stamp markers missing (data-hg-version/data-hg-date elements: {n}, meta version: {a}, meta release-date: {b})")
        if write and new != old:
            p.write_text(new, encoding="utf-8")
        elif not write and new != old:
            problems.append(f"{f}: version/date markers are out of date (run: python3 scripts/release.py stamp)")
    return problems


# ----------------------------------------------------------------- commands
def cmd_check(a):
    cfg = project()
    errs = []
    v = cfg["version"]
    if not SEMVER.match(v):
        errs.append(f"VERSION '{v}' is not X.Y.Z")
    ent = parse_changelog()
    rel = released(ent)
    if not rel:
        errs.append("CHANGELOG.md: no '## X.Y.Z — YYYY-MM-DD' block")
    else:
        if rel[0]["version"] != v:
            errs.append(f"CHANGELOG top version {rel[0]['version']} != VERSION {v}")
        for e in rel:
            for lang in ("nl", "en"):
                if not e[lang]:
                    errs.append(f"CHANGELOG {e['version']}: section '### {lang}' is empty")
    if a.tag and a.tag != f"v{v}":
        errs.append(f"tag {a.tag} != v{v} (VERSION)")
    if rel:
        errs += stamp(v, rel[0]["date"], write=False)
    # Blur Faces: the EUPL-1.2 text is the repo-root LICENSE file (build.py ships it as LICENSE.txt)
    if not ((ROOT / "LICENSE.txt").exists() or (ROOT / "LICENSE").exists()):
        errs.append("LICENSE (or LICENSE.txt) missing")
    if not (ROOT / "tool.json").exists():
        errs.append("tool.json missing")
    tf = ROOT / cfg.get("tool_file", "")
    if cfg.get("tool_file") and not tf.exists():
        errs.append(f"tool file {cfg['tool_file']} missing")
    if errs:
        sys.exit("release check FAILED:\n  - " + "\n  - ".join(errs))
    print(f"release check ok: {cfg['name']} v{v} ({rel[0]['date']})")


def bump_version(cur, how):
    if SEMVER.match(how):
        return how
    x, y, z = map(int, cur.split("."))
    return {"patch": f"{x}.{y}.{z + 1}", "minor": f"{x}.{y + 1}.0", "major": f"{x + 1}.0.0"}[how]


def cmd_bump(a):
    cfg = project()
    cur = cfg["version"]
    how = a.how
    cl = ROOT / "CHANGELOG.md"
    text = cl.read_text(encoding="utf-8")
    ent = parse_changelog()
    if how == "current":
        # release the version already in VERSION: it must be the top released block, not yet tagged
        new = cur
        date = latest()["date"]
    else:
        if how not in ("patch", "minor", "major") and not SEMVER.match(how):
            die(f"unknown bump '{how}' (patch|minor|major|current|X.Y.Z)")
        new = bump_version(cur, how)
        if tuple(map(int, new.split("."))) <= tuple(map(int, cur.split("."))):
            die(f"new version {new} must be greater than {cur}")
        un = [e for e in ent if e["version"] == "Unreleased"]
        if not un or not (un[0]["nl"] and un[0]["en"]):
            die("CHANGELOG.md needs a '## Unreleased' block with '### nl' and '### en' bullets before a release")
        date = a.date or datetime.date.today().isoformat()
        text = re.sub(r"^## Unreleased[ \t]*$", f"## {new} — {date}", text, count=1, flags=re.M)
        cl.write_text(text, encoding="utf-8")
        (ROOT / "VERSION").write_text(new + "\n", encoding="utf-8")
    probs = stamp(new, date, write=True)
    if probs:
        die("; ".join(probs))
    print(new)


def cmd_stamp(a):
    cfg = project()
    probs = stamp(cfg["version"], latest()["date"], write=True)
    if probs:
        die("; ".join(probs))
    print("stamped", cfg["version"], latest()["date"])


def cmd_notes(a):
    cfg = project()
    ver = a.version or cfg["version"]
    e = next((x for x in released(parse_changelog()) if x["version"] == ver), None)
    if not e:
        die(f"no CHANGELOG block for {ver}")
    out = [f"# {cfg['name']} {ver} — {e['date']}", ""]
    for lang, title in (("en", "English"), ("nl", "Nederlands"), ("de", "Deutsch")):
        out += [f"## {title}", ""] + [f"- {x}" for x in e[lang]] + [""]
    out += ["---", f"A tool by Homegrown IT Consulting. Licence: {cfg['license']} (see LICENSE.txt). "
            f"Verify the download with SHA256SUMS.txt."]
    print("\n".join(out))


def cmd_package(a):
    cfg = project()
    v = cfg["version"]
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    asset = f"{cfg['slug']}-v{v}.html"
    shutil.copyfile(ROOT / cfg["tool_file"], out / asset)
    shutil.copyfile(ROOT / "LICENSE.txt", out / "LICENSE.txt")
    sums = "".join(f"{hashlib.sha256((out / n).read_bytes()).hexdigest()}  {n}\n" for n in (asset, "LICENSE.txt"))
    (out / "SHA256SUMS.txt").write_text(sums, encoding="utf-8")
    print(sums, end="")


def cmd_info(a):
    cfg = project()
    print(f"name={cfg['name']}\nversion={cfg['version']}\ndate={latest()['date']}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    c = sp.add_parser("check"); c.add_argument("--tag"); c.set_defaults(f=cmd_check)
    b = sp.add_parser("bump"); b.add_argument("how"); b.add_argument("--date"); b.set_defaults(f=cmd_bump)
    sp.add_parser("stamp").set_defaults(f=cmd_stamp)
    n = sp.add_parser("notes"); n.add_argument("--version"); n.set_defaults(f=cmd_notes)
    p = sp.add_parser("package"); p.add_argument("--out", required=True); p.set_defaults(f=cmd_package)
    sp.add_parser("info").set_defaults(f=cmd_info)
    a = ap.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
