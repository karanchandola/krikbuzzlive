import { Match } from "../models/match.model.js";
import { Prediction } from "../models/prediction.model.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";

const createPrediction = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        const { innings, over, bucket } = req.body;
        const parsedInnings = Number(innings);
        const parsedOver = Number(over);

        if (!matchId || ![1, 2].includes(parsedInnings) || !Number.isInteger(parsedOver) || parsedOver < 1 || !bucket) {
            throw new ApiError(400, "Valid innings, over, and bucket are required");
        }
        const BUCKETS = ["0-5", "6-10", "11+"];
        if (!BUCKETS.includes(bucket)) {
            throw new ApiError(400, `Invalid bucket. Must be one of: ${BUCKETS.join(", ")}`);
        }

        const match = await Match.findById(matchId).lean();

        if (!match || match.status !== "live") {
            throw new ApiError(400, "Match is not live or does not exist");
        }

        if (
            !match.openOver ||
            match.openOver.innings !== parsedInnings ||
            parsedInnings !== match.currentInnings ||
            match.openOver.over !== parsedOver
        ) {
            throw new ApiError(400, "Predictions are closed for this over");
        }

        const prediction = await Prediction.create({
            user: req.user._id,
            username: req.user.username,
            match: matchId,
            cycle: match.cycle,
            innings: parsedInnings,
            over: parsedOver,
            bucket,
        });

        return res
            .status(201)
            .json(new ApiResponse(201, "Prediction created successfully", prediction));
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        if (error?.code === 11000) {
            return next(new ApiError(409, "You already submitted a prediction for this over"));
        }
        return next(new ApiError(500, "Failed to create prediction", [error?.message]));
    }
};

const getLeaderBoard = async (req, res) => {
    try {
        const { matchId } = req.params;
        const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);

        const match = await Match.findById(matchId).select("cycle status").lean();

        if (!match) {
            throw new ApiError(404, "Match not found");
        }
        // using { match: 1, cycle: 1, user: 1, points: 1 } index
        const leaderboard = await Prediction.aggregate([
            {
                $match: {
                    match: matchId,
                    cycle: match.cycle,
                    points: { $ne: null }, // Only count scored overs
                },
            },
            {
                $group: {
                    _id: "$user",
                    username: { $first: "$username" },
                    totalPoints: { $sum: "$points" },
                    exactHits: {
                        $sum: { $cond: [{ $eq: ["$points", 10] }, 1, 0] },
                    },
                    oversPlayed: { $sum: 1 },
                },
            },
            // Tie-breaker: higher points -> more 10-pt exact hits -> fewer overs needed
            {
                $sort: {
                    totalPoints: -1,
                    exactHits: -1,
                    oversPlayed: 1,
                },
            },
            { $limit: limit },
            {
                $project: {
                    _id: 0,
                    userId: "$_id",
                    username: 1,
                    totalPoints: 1,
                    exactHits: 1,
                    oversPlayed: 1,
                },
            },
        ]);


        // Attach 1-based rank
        const ranked = leaderboard.map((entry, idx) => ({
            rank: idx + 1,
            ...entry,
        }));

        return res
            .status(200)
            .json(new ApiResponse(200, "Leaderboard fetched successfully", ranked));
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to fetch leaderboard", [error?.message]));
    }
}

const getMyPredictions = async (req, res, next) => {
    try {
        const { matchId } = req.params;
        
        const match = await Match.findById(matchId).select("cycle status").lean();
        if (!match) {
            throw new ApiError(404, "Match not found");
        }
        
        // Uses your unique index prefix { user: 1, match: 1, cycle: 1, innings: 1, over: 1 }
        const predictions = await Prediction.find({
            user: req.user._id,
            match: matchId,
            cycle: match.cycle,
        })
            .sort({ innings: 1, over: 1 })
            .select("-__v")
            .lean();

        const totalPoints = predictions.reduce((sum, p) => sum + (p.points ?? 0), 0);


        return res.status(200).json(
            new ApiResponse(
                200,
                "User predictions fetched successfully",
                { predictions, totalPoints }
            )
        );
    } catch (error) {
        if (error instanceof ApiError) return next(error);
        return next(new ApiError(500, "Failed to fetch user predictions", [error?.message]));
    }
};

export {
    createPrediction,
    getLeaderBoard,
    getMyPredictions,
};
