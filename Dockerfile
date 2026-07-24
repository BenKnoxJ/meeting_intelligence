FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# The schema applies itself on boot so a fresh compose stack works without
# tribal knowledge; seeding stays a documented one-liner.
COPY --from=build /app/src/lib/db/schema.sql ./schema.sql
# The postgres driver is dependency-free but the standalone tracer misses it
# for the boot script; copied explicitly.
COPY --from=build /app/node_modules/postgres ./node_modules/postgres
COPY --from=build /app/scripts/migrate-on-boot.mjs ./migrate-on-boot.mjs
EXPOSE 3000
CMD ["sh", "-c", "node migrate-on-boot.mjs && exec node server.js"]
