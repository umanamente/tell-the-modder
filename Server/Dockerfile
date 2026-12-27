FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY core ./core
COPY node ./node
ENV DATA=/data
RUN mkdir /data && chown node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:8787/v1/health || exit 1
CMD ["node", "node/index.js"]
