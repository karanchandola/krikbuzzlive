// Fictional teams. Order matters: 6th player keeps wicket, last five bowl.
const team = (name, shortName, players) => ({
    name,
    shortName,
    players: players.map((player, i) => ({ playerId: `${shortName}-${i + 1}`, name: player })),
});

export const demoTeams = [
    team("Mumbai Mavericks", "MUM", [
        "A Sharma", "R Iyer", "V Nair", "S Kulkarni", "H Desai", "I Khan",
        "P Menon", "J Singh", "K Patil", "M Shaikh", "N Rao",
    ]),
    team("Delhi Dynamos", "DEL", [
        "R Verma", "S Gill", "A Kapoor", "D Malhotra", "T Yadav", "K Bhatt",
        "R Chauhan", "Y Tyagi", "M Arora", "P Bisht", "V Saini",
    ]),
];