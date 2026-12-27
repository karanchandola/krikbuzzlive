import { Router } from "express";

const router = Router();

// Legacy paths replaced by /api/matches/:matchId/chat:
// router.get("/:matchId", getMatchMessages);
// router.post("/:matchId", verifyJWT, sendMessage);

export default router;
