FROM node:20-slim

RUN apt-get update && apt-get install -y git curl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

RUN npm install -g @google/gemini-cli vercel pnpm

WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY src/ ./src/

ENV PORT=8080
EXPOSE 8080
CMD ["node", "src/index.js"]
