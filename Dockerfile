FROM node:20-slim

RUN apt-get update && apt-get install -y git curl ca-certificates gnupg && \
    rm -rf /var/lib/apt/lists/*

# Docker CLI (needs Docker socket mounted at runtime)
RUN install -m 0755 -d /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/debian/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/debian bookworm stable" \
    > /etc/apt/sources.list.d/docker.list && \
    apt-get update && apt-get install -y docker-ce-cli && rm -rf /var/lib/apt/lists/*

# GitHub CLI
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    | dd of=/usr/share/keyrings/githubcli-archive-keyring.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    > /etc/apt/sources.list.d/github-cli.list && \
    apt-get update && apt-get install -y gh && rm -rf /var/lib/apt/lists/*

# gcloud CLI
RUN curl -fsSL https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-cli-linux-x86_64.tar.gz \
    | tar -xz -C /opt && /opt/google-cloud-sdk/install.sh --quiet
ENV PATH="/opt/google-cloud-sdk/bin:${PATH}"

# Gemini CLI
RUN npm install -g @anthropic-ai/gemini-cli || npm install -g gemini-cli || true

WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY src/ ./src/

ENV PORT=8080
EXPOSE 8080
CMD ["node", "src/index.js"]
