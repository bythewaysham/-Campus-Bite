FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY scripts ./scripts
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm ci

COPY src ./src
RUN chown -R node:node /app

USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run migrate && npm start"]
