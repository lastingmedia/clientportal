import { gradientFor, initials } from "@/lib/format";

// A round profile picture, or the person's initials on a colour taken from their name when there is none.
export default function Avatar({ url, name, size = 28 }: { url?: string | null; name: string; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.4)) };
  return url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className="av" src={url} alt="" style={style} />
    : <span className="av" aria-hidden style={{ ...style, background: gradientFor(name) }}>{initials(name)}</span>;
}
