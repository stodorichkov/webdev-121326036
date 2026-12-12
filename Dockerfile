# ClubSeats: one Node process; the database is Neon PostgreSQL, reached through DATABASE_URL.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# package files first, so the dependency layer is cached until they change
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
# COPY keeps the build machine's file modes (a umask 077 checkout gives 700 folders), so make the
# code readable for everyone and writable for root only: node can run it but not change it
RUN chmod -R a+rX,go-w /app
# the app does not need root
USER node
EXPOSE 3000
CMD ["npm", "start"]
