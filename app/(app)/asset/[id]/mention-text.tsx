import type { Comment } from "./types";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Comment text with the people who were tagged picked out.
export default function MentionText({ text, mentions }: { text: string; mentions?: Comment["mentions"] }) {
  if (!mentions?.length) return <>{text}</>;
  const labels = [...new Set(mentions.map((m) => m.label))].sort((a, b) => b.length - a.length);
  const parts = text.split(new RegExp(`(@(?:${labels.map(esc).join("|")}))`, "g"));
  return <>{parts.map((p, i) => (i % 2 ? <span key={i} className="mention">{p}</span> : p))}</>;
}
