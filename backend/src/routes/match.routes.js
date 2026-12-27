import { Router } from "express";
import {
    getAllMatches,
    getMatchBalls,
    askMatch,
    simulateMatch,
    getMatchById,
} from "../controllers/match.controllers.js";
import { createPrediction, getLeaderBoard, getMyPredictions } from "../controllers/prediction.controllers.js";
import { getMatchMessages, sendMessage } from "../controllers/chat.controllers.js";
import { requireAdmin, verifyJWT } from "../middlewares/auth.middleware.js";

const router = Router();

router.get("/", getAllMatches);
router.get("/:matchId", getMatchById);
router.get("/:matchId/balls", getMatchBalls);
router.get("/:matchId/leaderboard", getLeaderBoard);

router.get("/:matchId/predictions", verifyJWT, getMyPredictions);
router.post("/:matchId/predictions", verifyJWT, createPrediction);

router.get("/:matchId/chat", verifyJWT, getMatchMessages);
router.post("/:matchId/chat", verifyJWT, sendMessage);

router.post("/:matchId/ask", askMatch);
router.post("/:matchId/simulate", verifyJWT, requireAdmin, simulateMatch);

// Legacy paths retained here for reference:
// router.get("/:matchId", getMatchById);
// Prediction: POST /api/predictions
// Leaderboard: GET /api/predictions/:matchId/leaderboard
// Chat: POST /api/chat/:matchId

export default router;
