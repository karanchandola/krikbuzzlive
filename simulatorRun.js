// Project root. Run with: node server.js
import { createServer } from "node:http";
import next from "next";
import nextEnv from "@next/env";
import mongoose from "mongoose";
import { startSimulator } from "./lib/simulator/simulator.js";

const dev = process.env.NODE_ENV !== "production";

nextEnv.loadEnvConfig(process.cwd(), dev);

const app = next({ dev });
const handle = app.getRequestHandler();

await app.prepare();
await mongoose.connect(process.env.MONGODB_URI);

const port = Number(process.env.PORT) || 3000;
createServer((req, res) => handle(req, res)).listen(port, () => {
    console.log(`Ready on http://localhost:${port}`);
});

await startSimulator({
    // The WebSocket broadcast will replace this log
    onBall: (b) => console.log(b.seq, `${b.scoreboard.runs}/${b.scoreboard.wickets} (${b.scoreboard.overs})`),
});