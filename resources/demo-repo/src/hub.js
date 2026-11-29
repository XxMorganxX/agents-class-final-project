// The hub keeps every open connection, grouped by user, so the server can find them later.
export class Hub {
  constructor() {
    this.byUser = new Map(); // userId -> Set of sockets (one per open tab)
  }

  join(userId, socket) {
    const sockets = this.byUser.get(userId) ?? new Set();
    sockets.add(socket);
    this.byUser.set(userId, sockets);
  }

  leave(userId, socket) {
    const sockets = this.byUser.get(userId);
    if (!sockets) return;
    sockets.delete(socket);
    if (sockets.size === 0) this.byUser.delete(userId);
  }

  broadcast(fromUserId, message) {
    const payload = JSON.stringify(message);
    for (const [userId, sockets] of this.byUser) {
      if (userId === fromUserId) continue;
      for (const socket of sockets) socket.send(payload);
    }
  }

  countSockets() {
    let total = 0;
    for (const sockets of this.byUser.values()) total += sockets.size;
    return total;
  }
}
