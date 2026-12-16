# The collaboration relay (relay/CLAUDE.md). Built from the repository root so the image
# carries LICENSE and NOTICE.md: docker build -f relay/Dockerfile . (relay/Dockerfile.dockerignore
# keeps the context to those and relay/). `ws` is plain JavaScript, so it installs on the
# builder's architecture and only the runtime stage differs per platform.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /relay
COPY relay/package.json relay/package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine
LABEL org.opencontainers.image.licenses="AGPL-3.0-only AND LicenseRef-EdenText-NOTICE"
WORKDIR /relay
COPY --from=build /relay/node_modules ./node_modules
COPY relay/package.json relay/server.mjs LICENSE NOTICE.md ./
USER node
EXPOSE 4390
CMD ["node", "server.mjs"]
