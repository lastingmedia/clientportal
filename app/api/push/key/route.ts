import { json } from "@/lib/guard";
import { pushPublicKey } from "@/lib/push";

// The public key the browser needs to subscribe. It's not secret.
export async function GET() {
  return json({ publicKey: pushPublicKey() });
}
