// Every message from a client is untrusted text until it has the expected shape.
export function parseMessage(raw) {
  let value;
  try {
    value = JSON.parse(String(raw));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  if (value.type !== "chat" || typeof value.text !== "string") return null;
  if (value.text.length === 0 || value.text.length > 500) return null;
  return { type: "chat", text: value.text };
}
