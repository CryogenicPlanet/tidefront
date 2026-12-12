FROM oven/bun:1.4.4 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:duel

FROM oven/bun:1.4.4
USER root
WORKDIR /app
COPY --from=build /app/service/dist ./dist
COPY --from=build /app/service/duel-server.js ./duel-server.js
# Railway mounts the volume as root. Only the private DB directory needs
# to be writable by the game process.
RUN command -v setpriv && command -v install
CMD ["sh", "-ec", "if [ -n \"$RAILWAY_VOLUME_MOUNT_PATH\" ]; then install -d -m 700 -o bun -g bun \"$RAILWAY_VOLUME_MOUNT_PATH/rooms\"; else chown bun:bun /app; fi; exec setpriv --reuid=bun --regid=bun --clear-groups bun duel-server.js"]
