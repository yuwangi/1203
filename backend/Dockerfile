# Build stage
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
# Initial install including dev dependencies for build
RUN npm config set registry https://registry.npmmirror.com
RUN npm ci
COPY . .
RUN npm run build
RUN npx tsc prisma/seed.ts --outDir dist --skipLibCheck --esModuleInterop

# Production stage
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
# Only production dependencies
RUN npm config set registry https://registry.npmmirror.com
RUN npm ci --only=production
RUN apk add --no-cache openssl ca-certificates
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY --from=builder /app/dist ./dist
# Prisma client might need generation
COPY prisma ./prisma
RUN npx prisma generate

COPY entrypoint.sh .
RUN chmod +x entrypoint.sh

EXPOSE 8000
ENTRYPOINT ["./entrypoint.sh"]
