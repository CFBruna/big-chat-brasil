# Multi-stage production Build
FROM node:24-alpine AS builder

WORKDIR /app

# Copy lockfiles and dependencies
COPY package*.json ./
RUN npm ci

# Copy source files
COPY . .

# Build Vite frontend asset bundles and compile typescript server CJS output via esbuild
RUN npm run build

# Production runner image
FROM node:24-alpine

WORKDIR /app

# Copy production package manifest and install only required production modules
COPY package*.json ./
RUN npm ci --omit=dev

# Copy build outcomes and necessary configs
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/openapi.yaml ./openapi.yaml
COPY --from=builder /app/.env* ./

# Port configured for ingress reverse proxies
EXPOSE 3000

ENV NODE_ENV=production

# Run compiled standalone Node.js server
CMD ["node", "dist/server.cjs"]
