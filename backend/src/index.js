import "dotenv/config";
import { connectDB } from "./db/index.js"
import app from "./app.js";
import { startSimulator } from "./simulator/simulator.js";
import { initWebSocket } from "./sockets/hub.js";

connectDB()
.then(async () => {
    const server = app.listen(process.env.PORT || 8000, async () => {
        console.log(`Server is running on port http://localhost:${process.env.PORT || 8000}`);
    });

    initWebSocket(server);
    await startSimulator();

    server.on("error", (err) => {
        console.error("Error starting the server:", err);
    });
})
.catch((err) => {
    console.error("Error connecting to MongoDB:", err);
})