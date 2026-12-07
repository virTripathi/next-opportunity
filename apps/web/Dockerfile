# syntax=docker/dockerfile:1

FROM node:24-slim AS builder
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/extension/package.json ./apps/extension/

RUN pnpm install --frozen-lockfile

COPY packages/shared-types ./packages/shared-types
COPY apps/extension ./apps/extension
COPY apps/web ./apps/web
COPY scripts/package-extension.mjs ./scripts/package-extension.mjs

ARG VITE_API_URL=
ARG VITE_WEB_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WEB_URL=$VITE_WEB_URL

RUN pnpm --filter @next-opportunity/shared-types build
RUN pnpm package:extension -- --target=auto
RUN pnpm --filter @next-opportunity/web build

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
