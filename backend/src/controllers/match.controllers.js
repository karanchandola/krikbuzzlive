import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";

const getAllMatches = async (req, res) => {
    try {
        const matches = await Match.find()
            .select("-teams.players -crease -__v")
            .sort({ createdAt: -1 })
            .lean({ virtuals: true }); // include virtuals like 'status' and 'score'
       
        if (!matches || matches.length === 0) {
            throw new ApiError(404, "No matches found");
        }

        return res.status(200).json(
            new ApiResponse(200, "Matches fetched successfully", matches)
        )
    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to fetch matches", error?.message || ""]);
    }
}

const getMatchById = async (req, res) => {
    try {
        const { matchId } = req.params;

        const match = await Match.findById(matchId).select("-teams.players -crease -__v").lean({ virtuals: true }); // include virtuals like 'status' and 'score'

        if(!match) {
            throw new ApiError(404, "Match not found");
        }

        return res.status(200).json(
            new ApiResponse(200, "Match fetched successfully", match)
        )
    } catch (error) {
        throw new ApiError(500, "Internal Server Error", ["Failed to fetch match", error?.message || ""]);
    }
}

const getMatchBalls = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
        const { innings, beforeSeq } = req.query;

        const match = await Match.findById(matchId).select("cycle currentInnings").lean();
        if (!match) {
            throw new ApiError(404, "Match not found");
        }

        // Always scope to the active demo cycle so previous replay loops don't leak in
        const query = {
            match: matchId,
            cycle: match.cycle,
        };

        if (innings !== undefined) {
            const parsedInnings = Number(innings);
            if (![1, 2].includes(parsedInnings)) {
                throw new ApiError(400, "Innings must be 1 or 2");
            }
            query.innings = parsedInnings;
        }

        // Cursor pagination using monotonically increasing seq
        if (beforeSeq !== undefined) {
            const parsedSeq = Number(beforeSeq);
            if (!Number.isInteger(parsedSeq) || parsedSeq < 1) {
                throw new ApiError(400, "Invalid beforeSeq value");
            }
            query.seq = { $lt: parsedSeq };
        }

        const balls = await Ball.find(query)
            .sort({ seq: -1 })
            .limit(limit)
            .select("-__v")
            .lean();

        // Remember: .lean() skips ballSchema's toJSON transform, so attach type: "ball" manually
        const formatted = balls.map((ball) => ({
            ...ball,
            type: "ball",
        }));

        return res
            .status(200)
            .json(new ApiResponse(200, "Match balls fetched successfully", formatted));
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to fetch match balls", [error?.message]));
    }
};

export {
    getAllMatches,
    getMatchById,
    getMatchBalls,
};