# NORDIC-OMNI web (Next.js 15). Build from the web/ directory:
#   docker build -t nordic-omni-web .
# NEXT_PUBLIC_* values are inlined at build time - rebuild when the public URL changes.

FROM node:20-bookworm-slim AS builder
WORKDIR /app

# Build-time placeholders satisfy src/lib/env.ts (it hard-fails at import).
# They are never used at runtime; real values come from the environment.
ENV DATABASE_URL=postgres://build:build@127.0.0.1:5432/build \
    DATABASE_ADMIN_URL=postgres://build:build@127.0.0.1:5432/build \
    SESSION_SECRET=build-only-placeholder-0123456789abcdef0123456789abcdef

# Required: NEXT_PUBLIC_* values are inlined into the bundle, so a wrong or
# missing origin poisons every generated link. Fail the build instead of
# silently baking localhost.
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_LIVEKIT_URL=ws://localhost:7880
RUN test -n "$NEXT_PUBLIC_APP_URL" && ! echo "$NEXT_PUBLIC_APP_URL" | grep -qE '^(https?://)?(localhost|127\.0\.0\.1)' \
    || (echo "ERROR: NEXT_PUBLIC_APP_URL must be the real public origin (got '$NEXT_PUBLIC_APP_URL')" && exit 1)
ARG NEXT_PUBLIC_SHOWCASE_VIDEO_URL=
ARG NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL=
ARG NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL=
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_LIVEKIT_URL=$NEXT_PUBLIC_LIVEKIT_URL \
    NEXT_PUBLIC_SHOWCASE_VIDEO_URL=$NEXT_PUBLIC_SHOWCASE_VIDEO_URL \
    NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL=$NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL \
    NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL=$NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL \
    NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /app

# Runtime tools used by media handling (magic bytes, privacy scrub, recordings).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pil ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    RECORDINGS_DIR=/data/recordings

COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 3000
CMD ["npm", "start"]
