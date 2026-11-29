import { test } from "node:test";
import assert from "node:assert/strict";
import { Hub } from "../src/hub.js";

const fakeSocket = () => ({ sent: [], send(data) { this.sent.push(data); } });

test("broadcast skips the sender", () => {
  const hub = new Hub();
  const alice = fakeSocket();
  const bob = fakeSocket();
  hub.join("alice", alice);
  hub.join("bob", bob);
  hub.broadcast("alice", { type: "chat", text: "hi" });
  assert.equal(alice.sent.length, 0);
  assert.equal(bob.sent.length, 1);
});
