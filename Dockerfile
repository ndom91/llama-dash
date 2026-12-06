# Node 25+ no longer bundles corepack.
ARG COREPACK_VERSION=0.36.0

FROM node:26-slim AS base
ARG COREPACK_VERSION
RUN npm install -g corepack@${COREPACK_VERSION} && corepack enable pnpm
WORKDIR /app

# Production node_modules hold native addons (better-sqlite3), so they are
# installed for each target platform.
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends git g++ make python3 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

# dist/ is platform-independent JavaScript, so build it once on the runner's
# own platform instead of under QEMU (slow, and it crashed vite on arm64).
# BuildKit ignores --platform on a stage reference, hence the repeated setup.
FROM --platform=$BUILDPLATFORM node:26-slim AS build
ARG COREPACK_VERSION
RUN npm install -g corepack@${COREPACK_VERSION} && corepack enable pnpm
RUN apt-get update && apt-get install -y --no-install-recommends git g++ make python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base AS amdgpu-top
ARG AMDGPU_TOP_VERSION=0.11.3
ARG TARGETARCH
RUN mkdir -p /opt/amdgpu_top && \
    if [ "$TARGETARCH" = "amd64" ]; then \
      apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && \
      curl -fsSL "https://github.com/Umio-Yasuno/amdgpu_top/releases/download/v${AMDGPU_TOP_VERSION}/amdgpu_top-${AMDGPU_TOP_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
        | tar -xz -C /opt/amdgpu_top --strip-components=1 && \
      rm -rf /var/lib/apt/lists/*; \
    fi

FROM base
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=amdgpu-top /opt/amdgpu_top/ /usr/local/bin/
COPY package.json prod-server.mjs ./

EXPOSE 3000
CMD ["node", "prod-server.mjs"]
