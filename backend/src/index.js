import "dotenv/config";
import { connectDB } from "./db/index.js"
import app from "./app.js";
import { startSimulator } from "./simulator/simulator.js";

connectDB()
.then(() => {
    const server = app.listen(process.env.PORT || 8000, async () => {
        console.log(`Server is running on port http://localhost:${process.env.PORT || 8000}`);
        await startSimulator({
            broadcast: (matchId, ball) =>
                // Broadcasting the ball to all connected clients for this match using socket.io later, for now just logging it
                console.log(ball.seq, ball.over, ball.ballInOver, ball.score),
        }); // Start the simulator after the server is up and running
    });

    server.on("error", (err) => {
        console.error("Error starting the server:", err);
    });
})
.catch((err) => {
    console.error("Error connecting to MongoDB:", err);
})