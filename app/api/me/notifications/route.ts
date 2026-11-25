import { guard, json } from "@/lib/guard";
import { FREQUENCIES, FREQUENCY_LABEL, getFrequency, setFrequency, type Frequency } from "@/lib/notify";

const options = FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABEL[value] }));

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json({ frequency: getFrequency(g.user.email), options });
}

export async function PUT(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const { frequency } = await req.json().catch(() => ({}));
  if (!FREQUENCIES.includes(frequency)) return json({ error: "invalid frequency" }, 400);
  setFrequency(g.user.email, frequency as Frequency);
  return json({ frequency });
}
