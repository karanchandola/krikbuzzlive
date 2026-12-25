import { Router } from "express";
import { createPrediction, getLeaderBoard } from "../controllers/prediction.controllers";
import { verifyJWT } from "../middlewares/auth.middleware";


const router = Router();


// public routes

router.route("/:matchId/leaderboard").get(
    getLeaderBoard,
)

// protected routes
router.route("/").post(
    verifyJWT,
    createPrediction,
)

router.route("/:matchId/my-predictions").get(
    verifyJWT,
    getMyPredictions,
)

export default router;