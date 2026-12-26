#!/usr/bin/env python3
"""Dev-only helper: run tests, run the PR checks locally, rebuild store zips.

Releases themselves are cut by CI (.github/workflows/release.yml) from
changes/*.md fragments after merge to main. Never ships, stdlib only.
"""
import argparse, hashlib, json, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Keep in sync with the git archive list in .github/workflows/release.yml.
SHIP = ["manifest.json", "background.js", "page-indicator.js", "LICENSE",
        "dashboard", "sidebar", "spotlight", "share", "icons", "fonts"]


class Fail(Exception):
    pass


def git(*args, check=True):
    # zip entries store local time; pin UTC so local builds match CI's byte for byte
    env = {**os.environ, "TZ": "UTC"}
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, env=env)
    if check and r.returncode:
        raise Fail(f"git {' '.join(args)} failed: {r.stderr.strip()}")
    return r.stdout.strip()


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def run_tests():
    return subprocess.run(["node", "--test"], cwd=ROOT).returncode


def consistency_errors():
    errs = []
    man = json.loads(read("manifest.json"))
    ver = man["version"]
    pkg = json.loads(read("package.json"))["version"]
    if pkg != ver:
        errs.append(f"version mismatch: manifest.json={ver} package.json={pkg}")
    if not re.search(rf"^## {re.escape(ver)}$", read("CHANGELOG.md"), re.M):
        errs.append(f"CHANGELOG.md has no line '## {ver}'")
    n = len(re.findall(r"tag: 'Latest'", read("dashboard/changelog-data.js")))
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


def branch_errors():
    """Mirror .github/workflows/pr.yml for a branch; no-op on main."""
    if git("rev-parse", "--abbrev-ref", "HEAD") == "main":
        return []
    base = git("merge-base", "origin/main", "HEAD")
    errs = []
    # Working tree vs merge-base, so uncommitted edits are caught before the PR.
    if re.search(r'^[-+].*"version"', git("diff", base, "--", "manifest.json", "package.json"), re.M):
        errs.append("version changed in this branch; CI bumps it after merge (see changes/README.md)")
    frags = [p for p in (ROOT / "changes").glob("*.md") if p.name != "README.md"]
    if not frags:
        print("warning: no changes/<branch>.md fragment; the PR check fails without one "
              "unless the PR is labeled skip-release")
    return errs


def cmd_check():
    errs = consistency_errors() + branch_errors()
    for e in errs:
        print("ERROR:", e)
    if errs:
        return 1
    print("consistency OK")
    if subprocess.run(["node", "scripts/release.mjs", "--check"], cwd=ROOT).returncode:
        return 1
    return run_tests()  # slow, so only after the cheap checks pass


def build(version):
    tag = f"v{version}"
    if not git("tag", "-l", tag):
        raise Fail(f"tag {tag} does not exist (git fetch --tags?)")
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


def cmd_selftest():
    with tempfile.TemporaryDirectory() as d:
        hashes = []
        for i in range(2):
            p = Path(d) / f"{i}.zip"
            git("archive", "--format=zip", "-o", str(p), "HEAD", *SHIP)
            hashes.append(hashlib.sha256(p.read_bytes()).hexdigest())
    assert hashes[0] == hashes[1], hashes
    assert not consistency_errors(), consistency_errors()
    print("selftest OK")
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("test", help="run node --test")
    sub.add_parser("check", help="consistency + PR checks + fragment check + tests")
    sub.add_parser("selftest", help="check this script's own assumptions")
    b = sub.add_parser("build", help="rebuild release/tabosaurus-X.Y.Z.zip from tag vX.Y.Z")
    b.add_argument("version", nargs="?")
    a = p.parse_args()
    try:
        if a.cmd == "test":
            return run_tests()
        if a.cmd == "check":
            return cmd_check()
        if a.cmd == "selftest":
            return cmd_selftest()
        build(a.version or json.loads(read("manifest.json"))["version"])
        return 0
    except Fail as e:
        print(f"error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
