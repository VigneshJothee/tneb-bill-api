FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY tsconfig.json ./
COPY src/ ./src/

EXPOSE 8095

CMD ["npx", "tsx", "src/main.ts"]
