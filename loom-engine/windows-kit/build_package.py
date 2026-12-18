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
    parser.add_argument("--intro", type=Path, required=True)
    parser.add_argument("--outro", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    staging = args.output.with_suffix(".partial")
    with ZipFile(staging, "w") as archive:
        for name in ("START-HERE.md", "Setup.cmd", "Scrape.cmd", "Render.cmd", "Worker.cmd", "Status.cmd", "Leads.cmd", "worker.py", "status_page.py", "leads_ui.py", "lead_pipeline.py", "demo_stage.py", "youtube_stage.py", "youtube_auth.py", "Benchmark.cmd", "benchmark_render.py", "BENCHMARK.md", "DEMO-APP-SETUP.md", "leads.env.example", "leads.config.example.json", "knowledge_rules.example.json", "CHATGPT-HANDOFF.md"):
            put(archive, KIT / name, name)
        put(archive, args.intro, "takes/intro.mov")
        put(archive, args.outro, "takes/outro.mov")
        for name in ("package.json", "package-lock.json", "remotion.config.ts", "tsconfig.json"):
            put(archive, VIDEO / name, f"loom-engine/video/{name}")
        put_tree(archive, VIDEO / "src", Path("loom-engine/video/src"))
        public = Path("loom-engine/video/public")
        for name in ("app-ui", "audio", "master", "opening", "stories", "video", "prospect/heide-aps"):
            put_tree(archive, VIDEO / "public" / name, public / name)
        for name in ("english.json", "english.srt", "timeline_words.json"):
            put(archive, VIDEO / "public" / name, public / name)
        for name in ("render_prospect.py", "customize_prospect_ui.py", "render_fonts.py", "loom_intro.py", "loom_outro.py", "outreach_checks.py"):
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
