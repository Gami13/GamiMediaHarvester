# syntax=docker/dockerfile:1.7

# --- Backend ---
FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS backend-builder
WORKDIR /app/backend
ARG TARGETOS
ARG TARGETARCH
COPY backend/go.mod backend/go.sum* ./
RUN --mount=type=cache,target=/go/pkg/mod \
	go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/root/.cache/go-build \
	GOOS=$TARGETOS GOARCH=$TARGETARCH CGO_ENABLED=0 \
	go build -ldflags="-s -w" -o /app/bin/harvester ./main.go

# --- Runtime ---
FROM debian:bookworm-slim AS runtime
ENV DATA_DIR=/data \
	SERVER_ADDR=0.0.0.0:8080
WORKDIR /app

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
	--mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
	rm -f /etc/apt/apt.conf.d/docker-clean && \
	apt-get update && \
	DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
	ca-certificates curl ffmpeg python3 && \
	curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && \
	chmod a+rx /usr/local/bin/yt-dlp && \
	mkdir -p /data

COPY --link --from=backend-builder /app/bin/harvester /usr/local/bin/harvester

EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/harvester"]
