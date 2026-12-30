# syntax=docker/dockerfile:1
# One image for the web app (the API plus the built React app) and the
# standalone MCP server; docker-compose.yml runs it both ways.

# ---- The React app ------------------------------------------------------
FROM node:22-slim AS client
WORKDIR /app
COPY client/package*.json client/
RUN npm ci --prefix client --include=dev
COPY client/ client/
# A few client files share code with the server
COPY server/ server/
# Same origin as the API
ENV VITE_API_URL=
RUN npm run build --prefix client

# ---- The server's production dependencies --------------------------------
FROM node:22-slim AS server-deps
WORKDIR /app/server
COPY server/package*.json server/.puppeteerrc.cjs ./
# Also downloads Chrome's headless shell into .cache/ for PDF exports
RUN npm ci --omit=dev

# ---- Runtime ---------------------------------------------------------------
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
# The libraries Chrome's headless shell needs to make PDF exports
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates fonts-liberation libatk-bridge2.0-0 libatk1.0-0 libcairo2 libcups2 \
    libdbus-1-3 libdrm2 libgbm1 libnss3 libpango-1.0-0 libxcomposite1 libxdamage1 \
    libxfixes3 libxkbcommon0 libxrandr2 \
    "$(apt-cache show libasound2t64 >/dev/null 2>&1 && echo libasound2t64 || echo libasound2)" \
  && rm -rf /var/lib/apt/lists/*
COPY --from=server-deps /app/server/node_modules server/node_modules
COPY --from=server-deps /app/server/.cache server/.cache
COPY server/ server/
COPY --from=client /app/client/dist client/dist
RUN mkdir -p server/uploads && chown -R node:node server/uploads
USER node
EXPOSE 5050 8765
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5050)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/server.js"]
