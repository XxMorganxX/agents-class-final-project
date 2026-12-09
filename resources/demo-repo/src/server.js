import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { Hub } from "./hub.js";
import { parseMessage } from "./messages.js";
import { startHeartbeat } from "./heartbeat.js";

const hub = new Hub();
const server = createServer();
const wss = new WebSocketServer({ server });

wss.on("connection", (socket, request) => {
  const userId = new URL(request.url, "http://localhost").searchParams.get("user") ?? "anonymous";
  hub.join(userId, socket);

  socket.on("message", (raw) => {
    const message = parseMessage(raw);
    if (message === null) return socket.send(JSON.stringify({ type: "error", reason: "bad message" }));
    hub.broadcast(userId, { type: "chat", from: userId, text: message.text });
  });

  socket.on("close", () => hub.leave(userId, socket));
});

startHeartbeat(wss);
server.listen(8080);
