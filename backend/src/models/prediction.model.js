import mongoose from "mongoose";

const predictionSchema = new mongoose.Schema({
    user: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: "User", 
        required: true 
    },
    userName: { 
        type: String, 
        required: true 
    }, // copied to avoid populate on every prediction
    match: { 
        type: String, 
        ref: "Match", 
        required: true 
    },
    cycle: { 
        type: Number, 
        required: true, 
        default: 1,
        min: 1,
    },
    innings: { 
        type: Number, 
        required: true, 
        min: 1, 
        max: 2 
    },
    over: { 
        type: Number, 
        required: true, 
        min: 1,
        max: 50,
    },
    bucket: { 
        type: String, 
        enum: ["0-5", "6-10", "11+"],
        required: true 
    },
    actualRuns: { 
        type: Number, 
        default: null,
        min: 0
    },
    points: { 
        type: Number, 
        enum: [0, 3, 10, null], 
        default: null 
    }, // null = not scored yet
}, { timestamps: true });


// 1. Prevent duplicate predictions per fan per over (Keep this)
predictionSchema.index(
    { user: 1, match: 1, cycle: 1, innings: 1, over: 1 }, 
    { unique: true }
);

// 2. Fast lookup when scoring an over at the end of 6 legal balls
predictionSchema.index({ match: 1, cycle: 1, innings: 1, over: 1 });

// 3. Fast leaderboard aggregation for the current match & demo cycle
predictionSchema.index({ match: 1, cycle: 1, user: 1, points: 1 });


export const Prediction = mongoose.models.Prediction || mongoose.model("Prediction", predictionSchema);