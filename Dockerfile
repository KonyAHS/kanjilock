# Build the PWA
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:web

# Runtime: Node serves the PWA and the read-only Anki API
FROM node:26-alpine
RUN apk add --no-cache ffmpeg && mkdir /data && chown 1000:1000 /data
WORKDIR /app
ENV NODE_ENV=production \
    NODE_NO_WARNINGS=1 \
    PORT=3005 \
    DIST=/app/dist \
    ANKI_PROFILE_DIR=/anki \
    DATA_DIR=/data
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/lib/ankiRead.ts src/lib/ankiCore.ts src/lib/date.ts src/lib/types.ts ./src/lib/
USER 1000:1000
EXPOSE 3005
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:3005/api/status >/dev/null || exit 1
CMD ["node", "server/server.ts"]
