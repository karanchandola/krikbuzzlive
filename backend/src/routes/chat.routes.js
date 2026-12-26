import { Router } from "express";
import { verifyJWT } from "../middlewares/auth.middleware.js";
import { sendMessage, getMatchMessages } from "../controllers/chat.controllers.js";

const router = Router();

router.get("/:matchId", getMatchMessages);
router.post("/:matchId", verifyJWT, sendMessage);

export default router;
