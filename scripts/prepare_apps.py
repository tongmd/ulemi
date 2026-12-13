"""Build static apps and guides from pinned Apache-2.0 sources. Never run installers."""
import argparse
import base64
import hashlib
import io
import json
import tarfile
from pathlib import Path
from urllib.request import urlopen

import desk_apps
import study_apps

UPSTREAM = "https://raw.githubusercontent.com/Prism-Shadow/penguin-harness/d81c37cd93e744ac07cf1e8fa2a302c109ccb3d4/"
HUMANIZER = {
    "id": "humanizer",
    "source": "https://github.com/Prism-Shadow/penguin-harness-apps/releases/download/v2026.11.23-rc.6/humanizer-0.2.19-rc.1.tgz",
    "integrity": "sha512-sY3x2kDWPXyZ2tLaNyQHQUir9f5FQirGswFrG3o/4kepBCL0jPx2UqyPgSeELnysUSRnGmTW1NpF5dZik0e6lg==",
}


def fetch(source, cached):
    if cached and cached.is_file():
        return cached.read_bytes()
    with urlopen(source, timeout=45) as response:
        return response.read(5_000_000)


def upstream_file(cache, name, path, digest):
    raw = fetch(UPSTREAM + path, cache and cache / name)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Unexpected digest for " + path)
    return raw


def package(entry, cache, changes):
    name = entry["id"]
    raw = fetch(entry["source"], cache and cache / (name + ".tgz"))
    if "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode() != entry["integrity"]:
        raise ValueError("Unexpected package digest for " + name)
    files = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
        size = 0
        for member in archive:
            if not member.isfile():
                continue
            size += member.size
            if size > 20_000_000:
                raise ValueError("Package too large")
            files[member.name.removeprefix("package/")] = archive.extractfile(member).read()
    if not files.get("LICENSE"):
        raise ValueError("Missing license for " + name)
    notices = [f"Adapted for Ulemi. Source: {entry['source']}\n{changes}"]
    for path, text in files.items():
        if Path(path).name.startswith(("LICENSE", "NOTICE", "THIRD-PARTY")):
            notices.append(text.decode())
    return files, "\n\n".join(notices)


def prepare(entry, cache, css):
    name = entry["id"]
    files, notices = package(entry, cache, "UI and storage modified for the Ulemi sandbox.")
    files["workbench-ui.css"] = css
    adapter = desk_apps if name in desk_apps.SUPPORTED else study_apps
    html = adapter.convert(name, files)
    if not html or len(html.encode()) > 480_000:
        raise ValueError("Invalid output for " + name)
    return html, notices


def writing_guides(output, cache):
    files, notices = package(HUMANIZER, cache, "Writing style reference only. Metadata and case study omitted, internal links adapted.")
    root = "skills/humanizer/"
    body = files[root + "SKILL.md"].decode().split("\n---\n", 1)[1].strip()
    body = body.split("\nThe full tell catalog is in ", 1)[0].rstrip()
    body = body.replace("[`reference/case-study.md`](reference/case-study.md)", "the original case study")
    body = body.replace("Now open [`reference/tells.md`](reference/tells.md)", "Use the catalog below")
    body = body.replace(
        "Per-language budgets and surface forms: [`reference/language-cues.md`](reference/language-cues.md), which indexes one `reference/<lang>-cues.md` file per language.",
        "Use the language cues appended below when available.")
    tells = files[root + "reference/tells.md"].decode()
    tells = tells.replace("[`case-study.md`](case-study.md)", "the original case study")
    tells = tells.replace("per-language surface forms are in [`language-cues.md`](language-cues.md)", "language cues follow when available")
    (output / "humanizer.guide").write_text(body + "\n\n" + tells)
    for lang in ("zh", "en", "ja", "de", "es", "fr"):
        (output / f"humanizer-{lang}.guide").write_text(files[root + f"reference/{lang}-cues.md"].decode())
    (output / "humanizer.txt").write_text(notices)


def analysis_guide(output, cache):
    path = "plugins/data-analysis/skills/data-analysis/SKILL.md"
    text = upstream_file(cache, "data-analysis.skill", path,
                         "519713281a7c67e4df0907a66baf4619666502dc38710033a3edf8cf37e91e48").decode()
    license_text = upstream_file(cache, "data-analysis.license", "LICENSE",
                                 "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4").decode()
    sections = ("Before you start", "Contract", "Bounded inspection", "Data semantics", "Verification")
    guide = "\n\n".join("## " + part.strip() for part in text.split("\n## ")
                        if part.split("\n", 1)[0] in sections)
    guide = guide.replace("deliverable, location, and format", "deliverable and format").replace("output path and format", "output and format")
    (output / "data-analysis.guide").write_text(guide + "\n")
    (output / "data-analysis.txt").write_text(
        f"Source: {UPSTREAM}{path}\nAdapted for Ulemi. Selected analysis sections, omitted filesystem instructions.\n"
        f"License: {UPSTREAM}LICENSE\n\n{license_text}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    css = upstream_file(args.cache, "workbench-ui.css", "packages/web/public/workbench-ui.css",
                        "dc36cc440fe27aa58b861752a764c5a1c2812122d605762496810d26eb263626")
    output = args.destination
    output.mkdir(parents=True, exist_ok=True)
    entries = json.loads(Path(__file__).with_name("apps.json").read_text())
    for entry in entries:
        html, notices = prepare(entry, args.cache, css)
        name = entry["id"]
        (output / f"{name}.html").write_text(html)
        (output / f"{name}.txt").write_text(notices)
        print(name, len(html.encode()))
    writing_guides(output, args.cache)
    analysis_guide(output, args.cache)
    index = [{k: item[k] for k in ("id", "title", "zh")} for item in entries]
    (output / "index.json").write_text(json.dumps(index, ensure_ascii=False))


if __name__ == "__main__":
    main()
