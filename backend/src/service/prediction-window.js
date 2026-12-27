export async function claimPredictionWindow(Match, {
    matchId,
    cycle,
    innings,
    over,
}) {
    const result = await Match.updateOne(
        {
            _id: matchId,
            cycle,
            status: "live",
            currentInnings: innings,
            "openOver.innings": innings,
            "openOver.over": over,
        },
        { $inc: { predictionRevision: 1 } }
    );
    return result.modifiedCount === 1;
}

export async function lockOpenOver(Match, {
    matchId,
    cycle,
    innings,
    over,
    nextOpenOver,
}) {
    const result = await Match.updateOne(
        {
            _id: matchId,
            cycle,
            status: "live",
            currentInnings: innings,
            "openOver.innings": innings,
            "openOver.over": over,
        },
        { $set: { openOver: nextOpenOver } }
    );
    return result.modifiedCount === 1;
}
