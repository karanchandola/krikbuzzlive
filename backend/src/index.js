import "dotenv/config";
import { connectDB } from "./db/index.js"
import app from "./app.js";

connectDB()
.then(() => {
    const server = app.listen(process.env.PORT || 8000, () => {
        console.log(`Server is running on port http://localhost:${process.env.PORT || 8000}`);
    });

    server.on("error", (err) => {
        console.error("Error starting the server:", err);
    });
})
.catch((err) => {
    console.error("Error connecting to MongoDB:", err);
})