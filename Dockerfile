FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force
# AWS and Azure icons. Fetched before the sources are copied, so editing the app
# doesn't download them again.
COPY scripts/fetch-cloud-icons.mjs ./scripts/
# Override to download from a mirror. The checksum must still match.
ARG AWS_ICONS_URL
ARG AZURE_ICONS_URL
RUN node scripts/fetch-cloud-icons.mjs
COPY tsconfig.json vite.config.ts ./
COPY scripts ./scripts
COPY assets ./assets
COPY src ./src
RUN npm run build

# The server is bundled into one file, so the final image needs no node_modules.
FROM node:24-slim
# Keeps the private version history of the drawings.
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=3777 DRAWINGS_DIR=/drawings SETTINGS_DIR=/settings
COPY package.json ./
COPY --from=build /app/dist ./dist
# /drawings is only the default. The settings volume remembers the folder chosen in the app.
RUN mkdir /drawings /settings && chown node:node /drawings /settings
USER node
EXPOSE 3777
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
