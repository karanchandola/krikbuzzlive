import "dotenv/config";
import http from "node:http";
import { connectDB } from "./db/index.js";
import app from "./app.js";
import { startSimulator, stopSimulator } from "./simulator/simulator.js";
import { initWebSocket } from "./sockets/hub.js";
import { startCommentaryWorker } from "./worker/commentry.worker.js";
import { connectRedis, disconnectRedis } from "./config/redis.config.js";

const PORT = process.env.PORT || 8000;

connectDB()
    .then(() => {
        const httpServer = http.createServer(app);
        const wss = initWebSocket(httpServer);

        httpServer.on("error", (err) => {
            console.error("Server error:", err);
            process.exit(1);
        });

        httpServer.listen(PORT, "0.0.0.0", async () => {
            console.log(`Server is running at http://localhost:${PORT}`);
            void connectRedis();
            startCommentaryWorker();    
            await startSimulator();
        });

        const shutdown = () => {
            stopSimulator();
            void disconnectRedis();
            wss.close();
            httpServer.close(() => {
                console.log("HTTP server closed.");
                process.exit(0);
            });
        };

        process.on("SIGTERM", shutdown);
        process.on("SIGINT", shutdown);
    })
    .catch((err) => {
        console.error("Error connecting to MongoDB:", err);
        process.exit(1);
    });
