# SiteGrade without Chrome rendering (about 200 MB). For rendering, PDFs and Lighthouse use Dockerfile.chrome.
FROM node:22-alpine
WORKDIR /app

# LOCAL_ADMIN=0: inside a container the visitor's address cannot be trusted, so the private tabs
# always need ADMIN_TOKEN.
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data LOCAL_ADMIN=0

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data

VOLUME /app/data
EXPOSE 3000
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
