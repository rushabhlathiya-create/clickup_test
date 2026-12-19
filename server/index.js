import { createApp } from "./app.js";
import { config } from "./config.js";
import { closePool, getPool } from "./db.js";

const server = createApp().listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
// Purge expired sessions now and hourly.
const purge = () => getPool().execute("DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()").catch((e) => console.error(e));
purge();
setInterval(purge, 60 * 60 * 1000).unref();

const stop = () => server.close(() => closePool().then(() => process.exit(0)));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
