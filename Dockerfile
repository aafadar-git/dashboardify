# Fallback build if Nixpacks cannot provide Bun (see DEPLOY.md, Step 5 note).
FROM oven/bun:1.3
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build
EXPOSE 3000
CMD ["bun", "run", "server/src/index.ts"]
