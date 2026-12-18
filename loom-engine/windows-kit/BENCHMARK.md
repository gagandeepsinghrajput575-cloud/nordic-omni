# Render benchmark guide

This measures the **video render stage** on your PC: one render from scratch and one that reuses the shot cache. It prints and saves real seconds, not projections.

## One-time setup

```bat
Setup.cmd
```

This installs the Python modules, Chromium and the locked npm packages. It needs internet access.

## Sanity check first

```bat
Render.cmd heide-aps --preview
```

Open `loom-engine\video\out\heide-aps-preview.mp4`. If the preview plays with audio, the kit is healthy.

## Test 1: cold vs warm on the same prospect (recommended)

```bat
Benchmark.cmd --fresh
```

What happens:
1. Your existing `loom-engine\video\out\.shot-cache` is **moved aside**, never deleted, to `.shot-cache-backup-<timestamp>`.
2. `heide-aps` renders from scratch (`-bench-cold.mp4`) and is timed.
3. `heide-aps` renders again (`-bench-warm.mp4`) with the cache populated and is timed.
4. A report is written to `loom-engine\video\out\benchmark-<timestamp>.md` and `.json`.

## Test 2: two prospects, second one on the cache

Prepare two prospect folders first (`loom-engine\video\public\prospect\<slug>\render_props.json` plus all images), then:

```bat
Benchmark.cmd --slug prospect-a --warm-slug prospect-b --fresh
```

`prospect-a` renders cold, then `prospect-b` renders with `prospect-a`'s cache in place. Shared master-only shots and unchanged UI shots are reused.

## Useful options

| Option | Meaning |
| --- | --- |
| `--concurrency 4` | Chrome tabs used for rendering (clamped to 1..8 and CPU count) |
| `--image-format jpeg` | Faster frame capture (default for the benchmark) |
| `--gl angle` | Try GPU rasterization later, after a CPU baseline |
| `--preview` | Quick smoke test instead of the full film |
| `--check` | Validate inputs and print the plan without rendering |
| `--report path\base` | Choose where the `.md`/`.json` report is written |

## Reading the report

```
- Cold: heide-aps in 1234.5s
- Warm: heide-aps in 123.4s
- Speedup: 10.00x
- Shot cache: 260 files, 812 MB
```

- **Cold** = no shot cache. This is the worst case for a brand-new prospect.
- **Warm** = every unchanged shot reused. This is the repeat case.
- **Speedup** = cold / warm.
- A real new prospect usually lands between the two, because some shots change and some are shared.

## Safety limits

- Run on AC power, on a hard surface with vents clear.
- Start with `--concurrency 4`; 8 is the ceiling. Lower it if the fan stays maxed and frame rate drops.
- Keep at least 20 GB free. Each render plus cache can be several GB.
- Close games and other heavy apps. Do not run two renders at once.
- To restore a moved cache, rename the `.shot-cache-backup-<timestamp>` folder back to `.shot-cache`.

## What this does not measure

Setup, scraping, demo creation, app capture and YouTube upload are separate stages with their own timings on the leads board (`Leads.cmd`, port 3114). This benchmark isolates the render so the cache effect is unambiguous.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| `Run Setup.cmd first` | Run `Setup.cmd` in the same folder. |
| `node_modules is missing` note | Run `Setup.cmd` (it runs `npm ci`). |
| Missing camera take | `takes\intro.mov` and `takes\outro.mov` must exist in the kit. |
| Missing prepared prospect | The slug needs `render_props.json` and all images under `loom-engine\video\public\prospect\<slug>`. |
| Render fails | Open the console output; the first Remotion error is the cause. Re-run `--check` after fixing. |
