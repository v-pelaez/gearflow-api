FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
# postinstall runs `prisma generate`, so the schema must be present before npm ci.
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runner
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
USER node
EXPOSE 3000
CMD ["node", "dist/main"]
