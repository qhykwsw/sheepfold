FROM node:24.22.1-bookworm-slim AS base
RUN npm install -g pnpm@12.11.2
WORKDIR /repo

# 只挑出依赖清单：源码改动时这一层的产物不变，下面的依赖安装就能命中缓存
FROM base AS manifests
COPY . /src
RUN mkdir /manifests && cd /src \
  && cp package.json pnpm-lock.yaml pnpm-workspace.yaml /manifests/ \
  && find apps packages -mindepth 2 -maxdepth 2 -name package.json -exec cp --parents {} /manifests/ \;

FROM base AS deps
COPY --from=manifests /manifests ./
RUN pnpm install --frozen-lockfile

FROM deps AS source
COPY . .

# worker 不从这一层派生：前台构建出了问题也不耽误 worker 上线
FROM source AS build
RUN pnpm --filter @sheepfold/admin --filter @sheepfold/web build

FROM source AS worker
ENV NODE_ENV=production
CMD ["pnpm", "--filter", "@sheepfold/worker", "start"]

FROM build AS admin
ENV NODE_ENV=production
# 容器内监听所有网卡，端口只在 compose 里映射到宿主机 127.0.0.1
CMD ["pnpm", "--filter", "@sheepfold/admin", "exec", "next", "start", "--hostname", "0.0.0.0", "--port", "3100"]

FROM build AS web
ENV NODE_ENV=production
CMD ["pnpm", "--filter", "@sheepfold/web", "exec", "next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
