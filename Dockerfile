FROM node:24-bookworm-slim AS client-build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/client/package.json packages/client/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/hub/package.json packages/hub/package.json
RUN npm ci

COPY . .
ARG VITE_SERVER_URL
ARG GIT_HASH
ARG GIT_BRANCH
ARG GIT_TAG
# The dev panels are compiled in only when this is 1; an image is never built that way.
ENV GIT_HASH=$GIT_HASH GIT_BRANCH=$GIT_BRANCH GIT_TAG=$GIT_TAG WST_DEV_TOOLS=0
RUN if [ -n "$VITE_SERVER_URL" ]; then \
      npm run build --workspace=@wst/client; \
    else \
      unset VITE_SERVER_URL && npm run build --workspace=@wst/client; \
    fi
# Fail the build if any dev panel code reached the bundle.
RUN if grep -rlE 'dev-ui-toggle|dev-panel|Dev Options|Dev Rooms|__wstGraph|wst-level-editor-draft' packages/client/dist --include='*.js'; then echo 'Dev tools found in the production client build' >&2; exit 1; fi

FROM nginx:alpine AS client
COPY --from=client-build /app/packages/client/dist/ /usr/share/nginx/html/
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80

FROM node:24-bookworm-slim AS server-deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/client/package.json packages/client/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/hub/package.json packages/hub/package.json
RUN npm ci --omit=dev --workspace=@wst/engine --workspace=@wst/server --workspace=@wst/hub

# The global hub service (see design-docs/networking/hub.md). Kept above the server, which stays the default target.
FROM node:24-bookworm-slim AS hub
WORKDIR /app
ENV NODE_ENV=production PORT=8090 WST_HUB_DB=/app/data/hub.db

COPY --from=server-deps /app/node_modules ./node_modules
COPY package.json ./package.json
COPY packages/hub/package.json ./packages/hub/package.json
COPY packages/hub/src ./packages/hub/src
# The database lives here; a new volume mounted on it takes this ownership.
RUN mkdir data && chown node:node data

USER node
EXPOSE 8090
CMD ["npm", "run", "start", "--workspace=@wst/hub"]

FROM node:24-bookworm-slim AS server
WORKDIR /app
ENV NODE_ENV=production PORT=8080

COPY --from=server-deps /app/node_modules ./node_modules
COPY package.json ./package.json
COPY packages/engine/package.json ./packages/engine/package.json
COPY packages/engine/src ./packages/engine/src
COPY packages/server/package.json ./packages/server/package.json
COPY packages/server/src ./packages/server/src
# The server reports to the hub with the reporter in this package.
COPY packages/hub/package.json ./packages/hub/package.json
COPY packages/hub/src ./packages/hub/src
# Campaign definitions (see campaigns/README.md) ship with the image, unlike the music and sound libraries.
COPY campaigns ./campaigns
# Redistributable (CC0) sound and music ship in the image. Licensed audio does not: docker-compose mounts
# assets/licensed read-only at /app/assets/licensed (see assets.lock.json and `npm run assets:check`).
COPY assets/core ./assets/core

USER node
EXPOSE 8080
# Not through npm: `docker stop` must reach the server, so that it can hand over its results and leave the hub.
CMD ["node", "--import", "tsx", "packages/server/src/index.ts"]