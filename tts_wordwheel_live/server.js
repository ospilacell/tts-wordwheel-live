const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));
app.use(express.json());

const players = new Map();
let game = { mode: "wheel", target: "KATA", clue: "Alat untuk melihat waktu", active: true };

function clean(s) { return String(s || "").trim().toUpperCase().replace(/[^A-Z0-9 ]/g, ""); }
function state() {
  return { game, leaderboard: [...players.entries()]
    .map(([username, score]) => ({ username, score }))
    .sort((a,b) => b.score-a.score).slice(0,30) };
}
io.on("connection", socket => {
  socket.emit("state", state());
  socket.on("demo_comment", ({username, comment}) => {
    const name = String(username || "Penonton").slice(0,32);
    const answer = clean(comment);
    const correct = game.active && answer && answer === clean(game.target);
    if (correct) players.set(name, (players.get(name) || 0) + 10);
    io.emit("comment_result", { username:name, comment:String(comment||"").slice(0,120), correct, points:correct?10:0 });
    io.emit("state", state());
  });
  socket.on("host_set_game", payload => {
    game = { ...game, ...payload, target: clean(payload.target), active: true };
    io.emit("state", state());
  });
  socket.on("host_reset", () => { players.clear(); io.emit("state", state()); });
});
app.get("/health", (_req,res) => res.json({ok:true, service:"TTS & Word Wheel demo server"}));
const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Demo server running on :${port}`));
