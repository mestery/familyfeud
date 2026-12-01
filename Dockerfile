# Family Feud — two-port node server, no build step.
# Build:  docker build -t familyfeud .
# Run:    docker run -p 8765:8765 -p 8766:8766 familyfeud
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY server.mjs ./
COPY lib/ lib/
COPY data/ data/
COPY js/ js/
COPY css/ css/
COPY assets/ assets/
COPY index.html display.html ./

ENV MASTER_PORT=8765 DISPLAY_PORT=8766
EXPOSE 8765 8766

CMD ["node", "server.mjs"]
