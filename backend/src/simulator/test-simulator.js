// Run: node test-simulator.js
import assert from "node:assert";
import { generateBall } from "./generateBall.js";
import { createInnings, applyBall } from "./matchRules.js";

const team = (shortName) => ({
    shortName,
    players: Array.from({ length: 11 }, (_, i) => ({ playerId: `${shortName}${i + 1}`, name: `${shortName} Player ${i + 1}` })),
});
const battingTeam = team("IND");
const bowlingTeam = team("AUS");

for (let n = 0; n < 2000; n++) {
    let { innings, crease } = createInnings(1, battingTeam, bowlingTeam);
    let result, total = 0, previousBowler = null;
    do {
        result = applyBall({ innings, crease, battingTeam, bowlingTeam }, generateBall());
        ({ innings, crease } = result);
        total += result.ball.runs.total;
        assert.ok(Number.isInteger(result.ball.ballNumber) && result.ball.ballNumber >= 1);
        if (result.overEnded) {
            assert.notStrictEqual(result.ball.bowler.playerId, previousBowler);
            previousBowler = result.ball.bowler.playerId;
        }
        assert.notStrictEqual(crease.striker.playerId, crease.nonStriker.playerId);
    } while (!result.inningsEnded);

    assert.strictEqual(total, innings.runs);
    assert.ok(innings.wickets <= 10 && innings.legalBalls <= 120);
    assert.ok(Object.values(crease.oversBowled).every((o) => o <= 4));
    if (n === 0) console.log("Sample innings:", innings);
}

console.log("2000 innings passed");