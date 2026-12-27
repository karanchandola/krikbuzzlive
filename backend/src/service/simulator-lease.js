const MATCH_ID = "demo";
const LEASE_DURATION_MS = 30_000;

export async function acquireSimulatorLease(Match, owner, now = new Date()) {
    const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);
    const match = await Match.findOneAndUpdate(
        {
            _id: MATCH_ID,
            $or: [
                { simulatorLockUntil: { $lte: now } },
                { simulatorLockUntil: { $exists: false } },
                { simulatorLockOwner: owner },
            ],
        },
        {
            $set: {
                simulatorLockOwner: owner,
                simulatorLockUntil: leaseUntil,
            },
        },
        { returnDocument: "after" },
    );
    return Boolean(match);
}

export async function releaseSimulatorLease(Match, owner) {
    await Match.updateOne(
        { _id: MATCH_ID, simulatorLockOwner: owner },
        { $unset: { simulatorLockOwner: 1, simulatorLockUntil: 1 } },
    );
}
