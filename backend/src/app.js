import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";


const app = express();

app.use(cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true,
}))


app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: true, limit: "16kb" }));
app.use(cookieParser());
app.use(express.static("public"));

// route imports
import userRoutes from "./routes/user.routes.js";
import matchRoutes from "./routes/match.routes.js";

app.get("/api/health", (req, res) => {
    res.status(200).json({ status: "ok" });
});
app.use("/api/auth", userRoutes);
app.use("/api/matches", matchRoutes);


// Legacy mounts replaced by match-scoped routes:
// app.get("/health", ...);
// import predictionRoutes from "./routes/prediction.routes.js";
// import chatRoutes from "./routes/chat.routes.js";
// app.use("/api/predictions", predictionRoutes);
// app.use("/api/chat", chatRoutes);
// app.use("/api/v1/users", userRoutes);
// app.use("/api/v1/predictions", predictionRoutes);
// app.use("/api/v1/chat", chatRoutes);
// app.use("/api/v1/matches", matchRoutes);

// 404 route
app.use((req, res, next) => {
    res.status(404).json({ message: "Route not found" });
});












export default app;