// Random picks only: no database and no match state

export function weightedPick(weights, random = Math.random) {
    const entries = Object.entries(weights);
    let r = random() * entries.reduce((sum, [, w]) => sum + w, 0);
    for (const [key, weight] of entries) {
        r -= weight;
        if (r < 0) return key;
    }
    return entries.at(-1)[0];
}

const DELIVERY = { none: 92, wide: 4, noball: 1, bye: 1.5, legbye: 1.5 };

const OUTCOME = { 0: 35, 1: 36, 2: 8, 3: 1, 4: 10, 6: 5, W: 5 };

const NOBALL_RUNS = { 0: 40, 1: 30, 2: 10, 4: 12, 6: 8 };

const BYE_RUNS = { 1: 85, 2: 8, 4: 7 };

const WICKETS = { caught: 58, bowled: 20, lbw: 12, runout: 7, stumped: 3 };


export function generateBall() {
    const extraType = weightedPick(DELIVERY);
    const ball = { extraType, runs: { batter: 0, extras: 0 }, wicketKind: null };

    if (extraType === "wide") {
        ball.runs.extras = 1;
    } else if (extraType === "noball") {
        ball.runs.extras = 1;
        ball.runs.batter = Number(weightedPick(NOBALL_RUNS));
    } else if (extraType === "bye" || extraType === "legbye") {
        ball.runs.extras = Number(weightedPick(BYE_RUNS));
    } else {
        const outcome = weightedPick(OUTCOME);
        if (outcome === "W") ball.wicketKind = weightedPick(WICKETS);
        else ball.runs.batter = Number(outcome);
    }
    return ball;
}