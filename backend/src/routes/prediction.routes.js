import { Router } from "express";

const router = Router();


// Legacy routes are now match-scoped in match.routes.js:
// router.route("/:matchId/leaderboard").get(getLeaderBoard);
// router.route("/").post(verifyJWT, createPrediction);
// router.route("/:matchId/my-predictions").get(verifyJWT, getMyPredictions);

export default router;