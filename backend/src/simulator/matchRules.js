// Cricket rules. Takes plain objects, returns new ones, never touches the database.
// Each team needs 11 players: index 5 is the wicketkeeper, 6-10 are the bowlers.

const ref = ({ playerId, name }) => ({ playerId, name });
const randomFrom = (list) => list[Math.floor(Math.random() * list.length)];

// Most overs left goes first (random on ties), never two overs in a row.
// With 5 bowlers this never runs out in a 20-over innings.
function pickBowler(team, oversBowled, previousId, maxOvers) {
    const eligible = team.players.slice(6, 11).filter(
        (p) => p.playerId !== previousId && (oversBowled[p.playerId] ?? 0) < maxOvers
    );
    const fewest = Math.min(...eligible.map((p) => oversBowled[p.playerId] ?? 0));
    return ref(randomFrom(eligible.filter((p) => (oversBowled[p.playerId] ?? 0) === fewest)));
}

export function createInnings(number, battingTeam, bowlingTeam, oversPerInnings = 20) {
    const maxOvers = Math.ceil(oversPerInnings / 5);
    const bowler = pickBowler(bowlingTeam, {}, null, maxOvers);
    return {
        innings: {
            number,
            battingTeam: battingTeam.shortName,
            bowlingTeam: bowlingTeam.shortName,
            runs: 0, wickets: 0, legalBalls: 0, completed: false,
        },
        crease: {
            striker: ref(battingTeam.players[0]),
            nonStriker: ref(battingTeam.players[1]),
            bowler,
            nextBatter: 2,
            oversBowled: { [bowler.playerId]: 1 },
        },
    };
}

// target = runs needed to win (second innings only)
export function applyBall({ innings, crease, battingTeam, bowlingTeam, oversPerInnings = 20, target = null }, delivery) {
    const next = { ...innings };
    const state = { ...crease, oversBowled: { ...crease.oversBowled } };
    const { extraType, runs, wicketKind } = delivery;
    const isLegal = extraType !== "wide" && extraType !== "noball";

    const over = Math.floor(innings.legalBalls / 6) + 1;
    const ballInOver = (innings.legalBalls % 6) + 1;

    next.runs += runs.batter + runs.extras;
    if (isLegal) next.legalBalls += 1;

    let wicket = null;
    if (wicketKind) {
        next.wickets += 1;
        wicket = { kind: wicketKind, playerOut: crease.striker };
        if (wicketKind === "caught" || wicketKind === "runout") {
            wicket.fielder = ref(randomFrom(
                bowlingTeam.players.filter((p) => p.playerId !== crease.bowler.playerId)
            ));
        } else if (wicketKind === "stumped") {
            wicket.fielder = ref(bowlingTeam.players[5]);
        }
    }

    const ball = {
        innings: innings.number,
        over,
        ballInOver,
        ballNumber: innings.legalBalls + 1,
        batter: crease.striker,
        nonStriker: crease.nonStriker,
        bowler: crease.bowler,
        runs: { ...runs, total: runs.batter + runs.extras },
        extraType,
        isLegal,
        wicket,
        score: { runs: next.runs, wickets: next.wickets, legalBalls: next.legalBalls },
    };

    const inningsEnded =
        next.wickets >= 10 ||
        next.legalBalls >= oversPerInnings * 6 ||
        (target !== null && next.runs >= target);
    const overEnded = isLegal && next.legalBalls % 6 === 0;
    next.completed = inningsEnded;

    if (wicket && next.wickets < 10) {
        state.striker = ref(battingTeam.players[state.nextBatter]);
        state.nextBatter += 1;
    }

    // Runs physically run: the 1-run penalty for wide/no-ball doesn't count
    const ran = extraType === "bye" || extraType === "legbye" ? runs.extras : runs.batter;
    const swap = () => ([state.striker, state.nonStriker] = [state.nonStriker, state.striker]);
    if (ran % 2 === 1) swap();

    if (overEnded && !inningsEnded) {
        swap();
        state.bowler = pickBowler(
            bowlingTeam, state.oversBowled, crease.bowler.playerId, Math.ceil(oversPerInnings / 5)
        );
        state.oversBowled[state.bowler.playerId] = (state.oversBowled[state.bowler.playerId] ?? 0) + 1;
    }

    return { ball, innings: next, crease: state, overEnded, inningsEnded };
}