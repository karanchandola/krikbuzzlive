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
app.use(express.static("public"));

export default app;


// route imports

import userRoutes from "./routes/user.routes.js";

app.use("/api/v1/users", userRoutes); //it passes the req like : https://localhost:8000/api/v1/users/register