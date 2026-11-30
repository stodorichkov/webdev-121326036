# ClubSeats: one Node process; the database is Neon PostgreSQL, reached through DATABASE_URL.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# package files first, so the dependency layer is cached until they change
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
# the app does not need root
USER node
EXPOSE 3000
CMD ["npm", "start"]
