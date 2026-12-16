FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache ffmpeg

FROM base AS deps
COPY package*.json ./
RUN npm ci --omit=dev

FROM base AS runner
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY index.js ./
COPY src ./src
RUN mkdir -p /app/storage/movies && chown -R node:node /app/storage

EXPOSE 5001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:5001/health || exit 1

USER node
CMD ["node", "index.js"]
