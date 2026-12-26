#!/usr/bin/env python3
"""Dev-only manager: run tests, cut deterministic releases. Never ships, stdlib only."""
import argparse, datetime, hashlib, json, re, subprocess, sys, tempfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SHIP = ["manifest.json", "background.js", "page-indicator.js", "LICENSE",
        "dashboard", "sidebar", "spotlight", "share", "icons", "fonts"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
EDITED = ["manifest.json", "package.json", "CHANGELOG.md", "dashboard/changelog-data.js"]
VER = re.compile(r"^\d+\.\d+\.\d+$")
JS_VERSION = re.compile(r"^([ \t]*)version: '([^']*)',[ \t]*$", re.M)


class Fail(Exception):
    pass


def git(*args, check=True):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    if check and r.returncode:
        raise Fail(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout.strip()


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def parse(v):
    return tuple(int(x) for x in v.split("."))


def bump_version(cur, bump):
    if bump in ("patch", "minor", "major"):
        a, b, c = parse(cur)
        new = {"patch": (a, b, c + 1), "minor": (a, b + 1, 0), "major": (a + 1, 0, 0)}[bump]
        return ".".join(map(str, new))
    if not VER.match(bump):
        raise Fail(f"invalid version '{bump}' (want patch|minor|major|X.Y.Z)")
    if parse(bump) <= parse(cur):
        raise Fail(f"{bump} is not greater than current {cur}")
    return bump


def stamp(md, js, version, date):
    md = re.sub(r"^## Unreleased[ \t]*$", f"## {version}", md, count=1, flags=re.M)
    js = re.sub(r"^[ \t]*tag: 'Latest',[ \t]*\n", "", js, flags=re.M)
    js = JS_VERSION.sub(
        lambda m: f"{m[1]}version: '{version}',\n{m[1]}date: '{date}',\n{m[1]}tag: 'Latest',"
        if m[2] == "Unreleased" else m[0], js, count=1)
    return md, js


def run_tests():
    return subprocess.run(["node", "--test"], cwd=ROOT).returncode


def consistency_errors():
    errs = []
    man = json.loads(read("manifest.json"))
    js = read("dashboard/changelog-data.js")
    first = JS_VERSION.search(js)
    ver = man["version"]
    vers = {"package.json": json.loads(read("package.json"))["version"],
            "changelog-data.js": first[2] if first else None}
    for name, v in vers.items():
        if v != ver:
            errs.append(f"version mismatch: manifest.json={ver} {name}={v}")
    if not re.search(rf"^## {re.escape(ver)}$", read("CHANGELOG.md"), re.M):
        errs.append(f"CHANGELOG.md has no line '## {ver}'")
    n = len(re.findall(r"tag: 'Latest'", js))
    if n != 1:
        errs.append(f"changelog-data.js has {n} tag: 'Latest' (want exactly 1)")
    refs = [man["background"]["service_worker"], man["side_panel"]["default_path"]]
    refs += [j for cs in man.get("content_scripts", []) for j in cs.get("js", [])]
    refs += list(man["action"]["default_icon"].values()) + list(man["icons"].values())
    refs += [r for w in man.get("web_accessible_resources", []) for r in w["resources"]]
    for r in refs:
        if not (ROOT / r).exists():
            errs.append(f"manifest references missing file: {r}")
        if not any(r == s or r.startswith(s + "/") for s in SHIP):
            errs.append(f"manifest references {r}, not covered by SHIP")
    errs += [f"SHIP entry missing: {s}" for s in SHIP if not (ROOT / s).exists()]
    return errs


def cmd_check():
    errs = consistency_errors()
    for e in errs:
        print("ERROR:", e)
    if errs:
        return 1
    print("consistency OK")
    return run_tests()  # slow, so only after the cheap checks pass


def build(version):
    tag = f"v{version}"
    if not git("tag", "-l", tag):
        raise Fail(f"tag {tag} does not exist")
    out = ROOT / "release"
    out.mkdir(exist_ok=True)
    zpath = out / f"tabosaurus-{version}.zip"
    # archive from a fixed ref, not the working tree, so rebuilds are byte-identical
    git("archive", "--format=zip", "-o", str(zpath), tag, *SHIP)
    with zipfile.ZipFile(zpath) as z:
        if "manifest.json" not in z.namelist():
            raise Fail("manifest.json not at zip root")
        zv = json.loads(z.read("manifest.json"))["version"]
    if zv != version:
        raise Fail(f"zip manifest version {zv} != {version}")
    print(f"{zpath}\nsha256 {hashlib.sha256(zpath.read_bytes()).hexdigest()}")


def check_preconditions(cur, new):
    if git("status", "--porcelain"):
        raise Fail("working tree is not clean; commit or stash first")
    if git("tag", "-l", f"v{new}"):
        raise Fail(f"tag v{new} already exists")
    if not re.search(r"^## Unreleased[ \t]*$", read("CHANGELOG.md"), re.M):
        raise Fail("CHANGELOG.md has no '## Unreleased' line")
    js = read("dashboard/changelog-data.js")
    m = JS_VERSION.search(js)
    head = js[m.start():js.find("items:", m.start())] if m else ""
    if not m or m[2] != "Unreleased":
        raise Fail("first TABOSAURUS_CHANGELOG entry is not version: 'Unreleased'")
    if re.search(r"^\s*(date|tag):", head, re.M):
        raise Fail("Unreleased changelog-data.js entry must not have date:/tag: lines")


def cmd_release(bump, dry, message):
    cur = json.loads(read("manifest.json"))["version"]
    new = bump_version(cur, bump)
    check_preconditions(cur, new)
    msg = f"Release {new}: {message}" if message else f"Release {new}"
    if dry:
        print(f"version: {cur} -> {new}\nfiles: {', '.join(EDITED)}\ncommit: {msg}\n"
              f"tag: v{new}\nzip: {ROOT / 'release' / f'tabosaurus-{new}.zip'}")
        return 0
    today = datetime.date.today()
    date = f"{MONTHS[today.month - 1]} {today.year}"
    try:
        for f in ("manifest.json", "package.json"):
            s = read(f)
            s2 = s.replace(f'"version": "{cur}"', f'"version": "{new}"', 1)
            if s2 == s:
                raise Fail(f'{f}: no "version": "{cur}" found')
            (ROOT / f).write_text(s2, encoding="utf-8")
        md, js = stamp(read("CHANGELOG.md"), read("dashboard/changelog-data.js"), new, date)
        (ROOT / "CHANGELOG.md").write_text(md, encoding="utf-8")
        (ROOT / "dashboard/changelog-data.js").write_text(js, encoding="utf-8")
        errs = consistency_errors()
        if errs:
            raise Fail("; ".join(errs))
        if run_tests():
            raise Fail("tests failed")
    except BaseException:
        git("checkout", "--", *EDITED, check=False)
        raise
    git("add", *EDITED)
    git("commit", "-m", msg)
    git("tag", "-a", f"v{new}", "-m", f"Tabosaurus {new}")
    build(new)
    print(f"released {new} (not pushed)")
    return 0


def cmd_selftest():
    for cur, b, want in [("0.4.4", "patch", "0.4.5"), ("0.4.9", "minor", "0.5.0"),
                         ("0.4.4", "major", "1.0.0"), ("0.4.4", "0.9.1", "0.9.1")]:
        assert bump_version(cur, b) == want, (cur, b)
    for bad in ["1.2", "v1.2.3", "abc", "0.4.4", "0.4.3", "0.3.9"]:
        try:
            bump_version("0.4.4", bad)
        except Fail:
            continue
        raise AssertionError(f"accepted {bad}")
    md, js = stamp("# Changelog\n\n## Unreleased\n\n- x\n\n## 0.4.4\n",
                   "  [\n    {\n      version: 'Unreleased',\n      items: [],\n    },\n"
                   "    {\n      version: '0.4.4',\n      date: 'Dec 2026',\n      tag: 'Latest',\n    },\n  ]\n",
                   "0.4.5", "Jan 2027")
    assert "## 0.4.5\n" in md and "Unreleased" not in md and "## 0.4.4" in md
    assert js.count("tag: 'Latest'") == 1 and "Unreleased" not in js
    assert "      version: '0.4.5',\n      date: 'Jan 2027',\n      tag: 'Latest',\n      items" in js
    assert js.index("0.4.5") < js.index("0.4.4")
    with tempfile.TemporaryDirectory() as d:
        hashes = []
        for i in range(2):
            p = Path(d) / f"{i}.zip"
            git("archive", "--format=zip", "-o", str(p), "HEAD", *SHIP)
            hashes.append(hashlib.sha256(p.read_bytes()).hexdigest())
    assert hashes[0] == hashes[1], hashes
    print("selftest OK")
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("test")
    sub.add_parser("check")
    sub.add_parser("selftest")
    r = sub.add_parser("release")
    r.add_argument("bump", nargs="?", default="patch")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("-m", "--message")
    b = sub.add_parser("build")
    b.add_argument("version", nargs="?")
    a = p.parse_args()
    try:
        if a.cmd == "test":
            return run_tests()
        if a.cmd == "check":
            return cmd_check()
        if a.cmd == "selftest":
            return cmd_selftest()
        if a.cmd == "release":
            return cmd_release(a.bump, a.dry_run, a.message)
        build(a.version or json.loads(read("manifest.json"))["version"])
        return 0
    except Fail as e:
        print(f"error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
