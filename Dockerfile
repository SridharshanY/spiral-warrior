FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
ENV NODE_ENV=production
EXPOSE 20000 20001
CMD ["node", "server/server.js"]
