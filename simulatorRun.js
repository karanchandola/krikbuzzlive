import mongoose from "mongoose";
import { startSimulator, simulatorEvents } from "./simulator/simulator.js";

await mongoose.connect("mongodb://127.0.0.1:27017/krikbuzz");

simulatorEvents.on("ball", (b) =>
    console.log(b.seq, `${b.over}.${b.ballInOver}`, b.runs.total, b.score.runs, b.score.wickets));
simulatorEvents.on("overScored", (o) =>
    console.log(`Over ${o.over} scored ${o.runs} runs`));
simulatorEvents.on("inningsEnd", (i) =>
    console.log(`Innings ${i.innings} ended`));


await startSimulator();