export async function createSimulatedBall(Ball, payload) {
    try {
        return await Ball.create(payload);
    } catch (error) {
        const keyPattern = error?.keyPattern;
        if (
            error?.code === 11000
            && keyPattern?.match === 1
            && keyPattern?.cycle === 1
            && keyPattern?.seq === -1
        ) {
            return null;
        }
        throw error;
    }
}
