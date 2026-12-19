import { createApp } from "./app.js";
import { config } from "./config.js";
import { closePool } from "./db.js";

const server = createApp().listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
const stop = () => server.close(() => closePool().then(() => process.exit(0)));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
