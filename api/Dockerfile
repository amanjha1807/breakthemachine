FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
# The embedded test database is not used in production: skip its 600 MB download.
ENV MONGOMS_DISABLE_POSTINSTALL=1
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY datasets ./datasets
COPY scripts ./scripts
COPY guide ./guide
COPY embeddings ./embeddings
USER node
ENV NODE_ENV=production
EXPOSE 8000
HEALTHCHECK --interval=30s CMD wget -qO- http://localhost:8000/health || exit 1
CMD ["node", "src/server.js"]
