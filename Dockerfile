FROM node:24-alpine AS builder

WORKDIR /app

RUN apk add --no-cache postgresql16-client
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm build

FROM node:24-alpine AS runner

WORKDIR /app

RUN apk add --no-cache postgresql16-client
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY --from=builder /app/dist ./dist
COPY scripts/entrypoint.sh ./scripts/entrypoint.sh
RUN chmod +x ./scripts/entrypoint.sh

ENV APP_HOST=0.0.0.0
ENV APP_PORT=3081
ENV BACKUP_DIR=/app/backups

EXPOSE 3081

ENTRYPOINT ["./scripts/entrypoint.sh"]
