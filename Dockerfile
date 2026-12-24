FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN NODE_OPTIONS="--max-old-space-size=128" npm install --omit=dev --no-audit --no-fund

COPY tsconfig.json ./
COPY src/ ./src/

EXPOSE 8095

CMD ["npx", "tsx", "src/main.ts"]
