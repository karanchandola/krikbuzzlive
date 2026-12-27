function playerId(player) {
    return String(player?.playerId ?? player?.name ?? "unknown");
}

function playerName(player) {
    return player?.name || "Unknown player";
}

function teamName(match, shortName) {
    return match?.teams?.find((team) => team.shortName === shortName)?.name || shortName || "Unknown team";
}

function summarizeInnings(match, balls, number) {
    const deliveries = balls.filter((ball) => Number(ball.innings) === Number(number));
    const storedInnings = match?.innings?.find((innings) => Number(innings.number) === Number(number));
    const lastBall = deliveries.at(-1);
    const score = lastBall?.score || {};
    const batters = new Map();
    const bowlers = new Map();
    const dismissals = [];

    for (const ball of deliveries) {
        const batterKey = playerId(ball.batter);
        const batter = batters.get(batterKey) || {
            name: playerName(ball.batter),
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
        };
        const batterRuns = Number(ball.runs?.batter) || 0;
        batter.runs += batterRuns;
        if (ball.extraType !== "wide") batter.balls += 1;
        if (batterRuns === 4) batter.fours += 1;
        if (batterRuns === 6) batter.sixes += 1;
        batters.set(batterKey, batter);

        const bowlerKey = playerId(ball.bowler);
        const bowler = bowlers.get(bowlerKey) || {
            name: playerName(ball.bowler),
            wickets: 0,
            runsConceded: 0,
        };
        bowler.runsConceded += Number(ball.runs?.total) || 0;
        if (ball.wicket && ball.wicket.kind !== "runout") bowler.wickets += 1;
        bowlers.set(bowlerKey, bowler);

        if (ball.wicket) {
            dismissals.push({
                player: playerName(ball.wicket.playerOut),
                kind: ball.wicket.kind,
                score: ball.score?.runs ?? null,
                wickets: ball.score?.wickets ?? null,
                over: ball.over,
                ball: ball.ballInOver,
            });
        }
    }

    const batterId = playerId(deliveries[0]?.batter);
    const bowlerId = playerId(deliveries[0]?.bowler);
    const teamForPlayer = (id) => match?.teams?.find((team) =>
        team.players?.some((player) => String(player.playerId) === id)
    )?.shortName;
    const battingTeam = storedInnings?.battingTeam || teamForPlayer(batterId);
    const bowlingTeam = storedInnings?.bowlingTeam || teamForPlayer(bowlerId);
    return {
        number: Number(number),
        battingTeam: teamName(match, battingTeam),
        bowlingTeam: teamName(match, bowlingTeam),
        runs: score.runs ?? storedInnings?.runs ?? 0,
        wickets: score.wickets ?? storedInnings?.wickets ?? 0,
        legalBalls: score.legalBalls ?? storedInnings?.legalBalls ?? 0,
        completed: storedInnings?.completed ?? false,
        batters: [...batters.values()].sort((left, right) => right.runs - left.runs),
        bowlers: [...bowlers.values()].sort((left, right) => right.wickets - left.wickets || left.runsConceded - right.runsConceded),
        topBatters: [...batters.values()].sort((left, right) => right.runs - left.runs).slice(0, 5),
        topBowlers: [...bowlers.values()].sort((left, right) => right.wickets - left.wickets || left.runsConceded - right.runsConceded).slice(0, 5),
        dismissals,
    };
}

export function buildMatchFacts(match, balls) {
    const inningsNumbers = [...new Set([
        ...(match?.innings || []).map((innings) => Number(innings.number)),
        ...balls.map((ball) => Number(ball.innings)),
    ])].filter(Number.isFinite).sort((left, right) => left - right);

    return {
        title: match?.title || "Cricket match",
        status: match?.status || "unknown",
        teams: (match?.teams || []).map(({ name, shortName }) => ({ name, shortName })),
        currentInnings: match?.currentInnings ?? null,
        innings: inningsNumbers.map((number) => summarizeInnings(match, balls, number)),
        recentDeliveries: balls.slice(-12).map((ball) => ({
            innings: ball.innings,
            over: ball.over,
            ball: ball.ballInOver,
            batter: playerName(ball.batter),
            bowler: playerName(ball.bowler),
            runs: ball.runs,
            wicket: ball.wicket ? {
                kind: ball.wicket.kind,
                player: playerName(ball.wicket.playerOut),
            } : null,
            commentary: ball.commentary?.text || null,
        })),
    };
}

export function buildInningsFacts(match, balls, number) {
    const matchFacts = buildMatchFacts(match, balls);
    const innings = matchFacts.innings.find((item) => item.number === Number(number)) || null;
    return {
        title: matchFacts.title,
        teams: matchFacts.teams,
        innings: innings ? { ...innings, completed: true } : null,
    };
}

export function hasOnlyFactNumbers(answer, facts) {
    const factNumbers = new Set(JSON.stringify(facts).match(/\b\d+(?:\.\d+)?\b/g) || []);
    const answerNumbers = answer.match(/\b\d+(?:\.\d+)?\b/g) || [];
    return answerNumbers.every((number) => factNumbers.has(number));
}
