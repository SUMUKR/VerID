import http from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { attachSocketServer } from "./realtime/socket.js";
import { logger } from "./utils/logger.js";

const app = createApp();
const server = http.createServer(app);
attachSocketServer(server);

server.listen(env.port, () => {
  logger.info("VeriID backend API listening", {
    port: env.port,
    env: env.nodeEnv,
  });
});
