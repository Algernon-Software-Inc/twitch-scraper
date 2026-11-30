FROM oven/bun:1.4.5 AS bun
FROM node:22-bookworm-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY scripts ./scripts
COPY next.config.ts tsconfig.json proxy.ts ./
RUN bun run build
EXPOSE 3000
CMD ["bun", "run", "next", "start", "-H", "0.0.0.0"]
