FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/database/package.json packages/database/tsconfig.json ./packages/database/
COPY packages/mcp-server/package.json packages/mcp-server/tsconfig.json ./packages/mcp-server/
COPY packages/agent/package.json packages/agent/tsconfig.json ./packages/agent/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/

RUN npm ci --workspaces=false --include-workspace-root || npm install --no-audit --no-fund

COPY packages ./packages
COPY apps/api ./apps/api
COPY dataset ./dataset
COPY scripts ./scripts

RUN npm --workspace=packages/shared run build \
 && npm --workspace=packages/database run build \
 && npm --workspace=packages/mcp-server run build \
 && npm --workspace=packages/agent run build \
 && npm --workspace=apps/api run build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "apps/api/dist/index.js"]
