import dotenv from "dotenv";
import { createApp } from "./src/server/app";
import { loadConfig } from "./src/server/config";

if (process.env.NODE_ENV !== "test") {
  dotenv.config();
}

const config = loadConfig();
const app = createApp();

if (!config.isTest) {
  app.listen(config.port, "0.0.0.0", () => {
    console.log(`[BCB Fullstack Server] running on http://0.0.0.0:${config.port}`);
  });
}

export { app };
