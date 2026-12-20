"""Package the current Windows renderer with the approved sample and camera takes."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

KIT = Path(__file__).resolve().parent
ENGINE = KIT.parent
VIDEO = ENGINE / "video"


def put_tree(archive, directory, destination):
    for file in sorted(directory.rglob("*")):
        relative = file.relative_to(directory)
        if not file.is_file() or any(part.startswith(".") or part == "__pycache__" for part in relative.parts):
            continue
        put(archive, file, destination / relative)


def put(archive, file, name):
    compressed_formats = {".mov", ".mp4", ".jpg", ".jpeg", ".png", ".woff2"}
    method = ZIP_STORED if file.suffix.lower() in compressed_formats else ZIP_DEFLATED
    archive.write(file, (Path("Windows_Render_Master") / name).as_posix(), compress_type=method)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    staging = args.output.with_suffix(".partial")
    with ZipFile(staging, "w") as archive:
        for name in ("START-HERE.md", "Setup.cmd", "Scrape.cmd", "Render.cmd", "Worker.cmd", "Status.cmd", "Leads.cmd", "worker.py", "status_page.py", "leads_ui.py", "lead_pipeline.py", "demo_stage.py", "youtube_stage.py", "youtube_auth.py", "Benchmark.cmd", "benchmark_render.py", "BENCHMARK.md", "DEMO-APP-SETUP.md", "leads.env.example", "leads.config.example.json", "knowledge_rules.example.json", "CHATGPT-HANDOFF.md"):
            if (KIT / name).is_file():
                put(archive, KIT / name, name)
        handoff = ENGINE.parent / "docs" / "handoffs" / "WINDOWS-OUTREACH-HANDOFF.md"
        if handoff.is_file():
            put(archive, handoff, "HANDOFF.md")
        if (KIT / "pilot-manifest.json").is_file():
            put(archive, KIT / "pilot-manifest.json", "pilot-manifest.json")
        guide = ENGINE.parent / "docs" / "handoffs" / "WINDOWS-AI-OPERATOR-GUIDE.md"
        if guide.is_file():
            put(archive, guide, "OPERATOR-GUIDE.md")
        takes = KIT / "takes"
        if takes.is_dir():
            put_tree(archive, takes, Path("takes"))
        masters = KIT / "masters"
        if masters.is_dir():
            put_tree(archive, masters, Path("masters"))
        if not (takes.is_dir() and any(takes.glob("outro*"))):
            print("WARNING: no outro take - only preview renders until the owner provides it.")
        for name in ("package.json", "package-lock.json", "remotion.config.ts", "tsconfig.json"):
            if (VIDEO / name).is_file():
                put(archive, VIDEO / name, f"loom-engine/video/{name}")
        put_tree(archive, VIDEO / "src", Path("loom-engine/video/src"))
        public = VIDEO / "public"
        for name in ("app-ui", "audio", "master", "opening", "stories", "video"):
            if (public / name).is_dir():
                put_tree(archive, public / name, Path("loom-engine/video/public") / name)
        prospect = public / "prospect"
        if prospect.is_dir():
            for company in sorted(path for path in prospect.iterdir() if path.is_dir()):
                put_tree(archive, company, Path("loom-engine/video/public/prospect") / company.name)
        for name in ("english.json", "english.srt", "timeline_words.json"):
            if (public / name).is_file():
                put(archive, public / name, Path("loom-engine/video/public") / name)
        for name in ("render_prospect.py", "customize_prospect_ui.py", "render_fonts.py", "loom_intro.py", "loom_outro.py", "outreach_checks.py", "fast_composite.py", "fast_handlers.py", "build_pilot_plates.py", "prepare_presenter_takes.py"):
            put(archive, VIDEO / "scripts" / name, f"loom-engine/video/scripts/{name}")
        for name in ("README.md", "requirements.txt", "scrape_prospect.py", "media_pipeline.py", "schemas.py", "prospects.sample.csv", "test_scraper.py"):
            put(archive, ENGINE / "scraper" / name, f"loom-engine/scraper/{name}")
        put(archive, ENGINE.parent/"SCALIX_OUTREACH.md", "reference/SCALIX_OUTREACH.md")
        master = Path("out/master/intro/body.mp4")
        put(archive, VIDEO / master, Path("loom-engine/video") / master)
    staging.replace(args.output)
    print(args.output)


if __name__ == "__main__":
    main()
