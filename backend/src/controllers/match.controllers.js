import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import ApiError from "../utils/ApiError.js";
import { bowlOneBall } from "../simulator/simulator.js";
import { answerMatchQuestion } from "../service/llm.service.js";
import { buildMatchFacts } from "../service/match.facts.js";
import { ApiResponse } from "../utils/ApiResponse.js";

const getAllMatches = async (req, res) => {
    try {
        const matches = await Match.find()
            .select("-teams.players -crease -__v")
            .sort({ createdAt: -1 })
            .lean({ virtuals: true }); // include virtuals like 'status' and 'score'
       
        return res.status(200).json(matches);
    } catch (error) {
        throw new ApiError(500, "Failed to fetch matches", [error?.message || ""]);
    }
}

const getMatchById = async (req, res) => {
    try {
        const { matchId } = req.params;
        
        if(matchId !== "demo" && !matchId.match(/^[a-f\d]{24}$/i)) {
            throw new ApiError(400, "Invalid match ID format");
        }

        const match = await Match.findById(matchId)
            .select("-teams.players -crease -__v")
            .lean({ virtuals: true });
        if (!match) {
            throw new ApiError(404, "Match not found");
        }
        return res.status(200).json(
            new ApiResponse(200, "Match fetched successfully", match)
        )
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(500, "Failed to fetch match", [error?.message || ""]);
    }
}

const getMatchBalls = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const since = Number(req.query.since ?? 0);

        if (!Number.isInteger(since) || since < 0) {
            throw new ApiError(400, "since must be a non-negative integer");
        }

        const match = await Match.findById(matchId).select("_id").lean();
        if (!match) {
            throw new ApiError(404, "Match not found");
        }

        const balls = await Ball.find({ match: matchId, seq: { $gt: since } })
            .sort({ seq: 1 })
            .select("-__v")
            .lean();

        // Remember: .lean() skips ballSchema's toJSON transform, so attach type: "ball" manually
        const formatted = balls.map((ball) => ({
            ...ball,
            type: "ball",
        }));

        return res.status(200).json({ balls: formatted });
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to fetch match balls", [error?.message]));
    }
};

const askMatch = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
        if (!question) throw new ApiError(400, "Question is required");
        if (question.length > 1000) throw new ApiError(400, "Question cannot exceed 1000 characters");

        const match = await Match.findById(matchId)
            .select("title status teams.name teams.shortName currentInnings innings cycle")
            .lean();
        if (!match) throw new ApiError(404, "Match not found");

        const balls = await Ball.find({ match: matchId, cycle: match.cycle })
            .sort({ seq: 1 })
            .select("innings over ballInOver batter bowler runs wicket score commentary")
            .lean();
        const facts = buildMatchFacts(match, balls);
        const answer = await answerMatchQuestion(question, facts);
        return res.status(200).json({ answer });
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        const status = error?.message?.includes("No LLM provider") ? 503 : 502;
        return next(new ApiError(status, "Unable to answer match question", [error?.message]));
    }
};

const simulateMatch = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        if (matchId !== "demo" || !(await Match.exists({ _id: matchId }))) {
            throw new ApiError(404, "Simulatable match not found");
        }

        const ball = await bowlOneBall();
        if (!ball) {
            throw new ApiError(409, "The demo simulator is active on another server; try again shortly");
        }
        return res.status(200).json({ ball: ball.toJSON() });
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to simulate ball", [error?.message]));
    }
};

export {
    getAllMatches,
    getMatchById,
    getMatchBalls,
    askMatch,
    simulateMatch,
};