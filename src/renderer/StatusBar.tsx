/**
 * StatusBar (C20): the notices main's status asks for, above the card. The model-failure notice
 * (US-28) and the cap notices (US-27) come and go with the status; a log write failure is reported
 * once and stays (US-32). The preparing indicator (US-17) sits in the footer and the idle card.
 */
import { CONFIG } from "../shared/config";
import type { StatusView } from "../shared/schemas";

export function StatusBar({ status }: { readonly status: StatusView | undefined }) {
  if (status === undefined) return null;
  const text = CONFIG.windowText;
  const notices: { key: string; text: string; tone: "warn" | "stop" }[] = [];
  if (status.capsReached.includes("haikuUsd")) notices.push({ key: "haiku", text: text.haikuCapReached, tone: "stop" });
  if (status.modelUnavailable) notices.push({ key: "model", text: text.modelUnavailable, tone: "warn" });
  if (status.capsReached.includes("builderCalls")) notices.push({ key: "builder", text: text.builderCapReached, tone: "warn" });
  if (status.logWriteFailed) notices.push({ key: "log", text: text.logWriteFailed, tone: "warn" });
  if (notices.length === 0) return null;
  return (
    <div className="notices" role="status">
      {notices.map((notice) => (
        <p key={notice.key} className={`notice ${notice.tone}`}>
          {notice.text}
        </p>
      ))}
    </div>
  );
}
