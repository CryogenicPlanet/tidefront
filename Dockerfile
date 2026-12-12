FROM oven/bun:1.4.4 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:duel

FROM oven/bun:1.4.4
WORKDIR /app
COPY --from=build /app/service/dist ./dist
COPY --from=build /app/service/duel-server.js ./duel-server.js
USER bun
CMD ["bun", "duel-server.js"]
