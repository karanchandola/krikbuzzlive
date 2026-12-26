import { Router } from "express";
import {
    getAllMatches,
    getMatchById,
    getMatchBalls,
} from "../controllers/match.controllers.js";

const router = Router();

router.get("/", getAllMatches);
router.get("/:matchId", getMatchById);
router.get("/:matchId/balls", getMatchBalls);

export default router;
