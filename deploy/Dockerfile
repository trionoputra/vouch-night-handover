FROM node:22-alpine
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
# No dependency needs an install script at runtime (esbuild is only used by tsx/vitest in dev).
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build && pnpm prune --prod --ignore-scripts
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/server.js"]
