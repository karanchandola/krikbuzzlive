import "dotenv/config";
import { connectDB } from "./db/index.js"
import app from "./app.js";
import { startSimulator, stopSimulator } from "./simulator/simulator.js";
import { initWebSocket } from "./sockets/hub.js";
import http from "node:http";

connectDB()
.then(async () => {
    // const server = app.listen(process.env.PORT || 8000, async () => {
    //     console.log(`Server is running on port http://localhost:${process.env.PORT || 8000}`);
    // });

    // initWebSocket(server);
    // await startSimulator();

    // server.on("error", (err) => {
    //     console.error("Error starting the server:", err);
    // }); //old

    const httpServer = http.createServer(app);
    const io = initWebSocket(httpServer); 

    app.set("io", io); // Make io accessible in routes/controllers via req.app.get("io")

    httpServer.listen(process.env.PORT || 8000, async () => {
        console.log(`Server is running on port http://localhost:${process.env.PORT || 8000}`);
        await startSimulator();
    })

    const shutdown = async () => {
        stopSimulator();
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
})