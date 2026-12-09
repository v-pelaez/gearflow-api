FROM node:26-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
# postinstall runs `prisma generate`, so the schema must be present before npm ci.
COPY prisma ./prisma
COPY prisma.config.ts ./
# prisma generate infers the import extension (.js vs .ts) from tsconfig.json; without it the compiled client requires .ts files and crashes at start.
COPY tsconfig.json ./
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
# `npm run build` first generates src/metadata.ts (Swagger plugin metadata, git-ignored).
RUN npm run build

FROM node:26-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# The Prisma CLI is a runtime dependency (migrate deploy on start); its postinstall fetches the engines.
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist ./dist
# Static /demo playground; served from outside dist, so nest build does not copy it.
COPY public ./public
# Declared late on purpose: a new commit changes this value on every build, and an ARG invalidates the cache of
# every later instruction, so only the cheap tail of the stage is rebuilt. Not a secret: GET /health reports it.
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=$GIT_COMMIT
USER node
EXPOSE 3000
# Liveness only: a database outage must not make orchestrators restart the API. fetch because Alpine has no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main"]
