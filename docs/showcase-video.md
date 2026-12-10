# Showcase intro video delivery

`/showcase/[slug]` reads three public asset URLs from the web app environment:

- `NEXT_PUBLIC_SHOWCASE_VIDEO_URL`
- `NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL`
- `NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL`

Each URL may contain `{slug}` to select that prospect's R2 object. Example:
`https://media.example.dk/showcases/{slug}/intro.mp4`. Keep `{slug}` in the URL
to use a different video for each prospect. The intro opens first for every
workspace marked `demo`. If the video is missing or fails to load, the intro
shows a placeholder and lets the prospect continue to the guide. After signup,
use **Remove video** on the demo card in `/agency` to switch the workspace to
`client` and hide the intro and replay control on the next page request.

Encode a 1080p, 30 fps H.264 MP4 with its metadata at the front of the file so
playback can begin before the full download. Keep the source's audio unless the
intro is intentionally silent:

```sh
ffmpeg -i input.mov -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30" \
  -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart intro.mp4
```

Export the opening frame as the poster (`-ss 0 -frames:v 1`) and provide a
UTF-8 WebVTT caption file. Configure R2 public access through a custom domain,
with `video/mp4`, `image/jpeg`, and `text/vtt; charset=utf-8` content types and
CORS allowing `GET` from the showcase origin. The player uses native controls,
`playsInline`, and falls back to a visible tap-to-play button when Safari blocks
autoplay. Captions are attached as a default browser track when configured.

The repository currently contains no intro video, poster, WebVTT captions, or R2
domain credentials. Therefore playback quality, actual captions, and 4G behavior
must be checked after the owner uploads those assets and sets the three URLs.
