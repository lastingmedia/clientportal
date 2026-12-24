// Turns the plain-text body of our emails into a clean HTML email: a dark header with the logo, readable
// body, an optional button, and a quiet footer. The text version is always sent too.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)])/g;
// [label](url) becomes a named link; *a whole paragraph* in asterisks is italic. The plain-text version gets "label: url" and no asterisks.
const MD = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
const anchor = (label: string, url: string) => `<a href="${url.replace(/&/g, "&amp;")}" style="color:#17171c;font-weight:600;text-decoration:underline">${esc(label)}</a>`;
const inline = (s: string) => { let out = "", last = 0; for (const m of s.matchAll(MD)) { out += linkify(s.slice(last, m.index)) + anchor(m[1], m[2]); last = (m.index ?? 0) + m[0].length; } return out + linkify(s.slice(last)); };
export const plainText = (t: string) => t.replace(MD, "$1: $2").replace(/^\*([^\n]+)\*$/gm, "$1");
const linkify = (s: string) => esc(s).replace(URL_RE, (u) => `<a href="${u}" style="color:#17171c;text-decoration:underline;word-break:break-all">${u}</a>`);

export type Cta = { label: string; url: string };

const P = "margin:0 0 14px;font-size:15px;line-height:1.6;color:#2b2b33";

export function renderEmail(text: string, o: { brand: string; logoUrl?: string | null; cta?: Cta; unsubscribeUrl?: string; settingsUrl?: string }): string {
  const blocks = text.split(/\n{2,}/).map((b) => b.replace(/\s+$/, "")).filter((b) => b.trim());
  const out: string[] = [];
  const footer: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    if (/^(Change how often|Unsubscribe in one click)/.test(lines[0])) { footer.push(...lines); continue; }
    const it = /^\*([\s\S]+)\*$/.exec(block.trim());
    if (it) { out.push(`<p style="${P}"><em>${inline(it[1])}</em></p>`); continue; }
    if (!/^\s/.test(lines[0]) && lines.length > 1 && lines.slice(1).every((l) => /^\s/.test(l))) {
      // a group: a heading, bullet lines, and link lines ("Open: url", "Compare v1 → v2 (…): url")
      const items = lines.slice(1).map((l) => l.trim());
      const bullets = items.filter((l) => l.startsWith("•")).map((l) => `<li style="margin:0 0 6px;font-size:14.5px;line-height:1.5;color:#2b2b33">${esc(l.replace(/^•\s*/, ""))}</li>`).join("");
      const links = items.filter((l) => !l.startsWith("•")).map((l) => {
        const m = /^(.*?):\s*(https?:\/\/\S+)$/.exec(l);
        if (m && o.cta && m[2] === o.cta.url) return ""; // the button already goes there
        return m ? `<a href="${m[2]}" style="display:inline-block;margin:6px 14px 0 0;font-size:14px;font-weight:600;color:#17171c;text-decoration:underline">${esc(m[1] === "Open" ? "Open →" : m[1])}</a>` : `<div style="font-size:14px;color:#2b2b33">${linkify(l)}</div>`;
      }).join("");
      out.push(`<div style="margin:0 0 18px;padding:14px 16px;border:1px solid #e6e4de"><div style="font-size:15px;font-weight:700;color:#17171c;margin:0 0 8px">${esc(lines[0])}</div>${bullets ? `<ul style="margin:0 0 4px;padding-left:18px">${bullets}</ul>` : ""}${links}</div>`);
    } else {
      // the button carries the main link, so a paragraph shouldn't repeat it as a raw URL
      const shown = (o.cta ? lines.map((l) => l.split(o.cta!.url).join("").trim()) : lines).filter((l) => l.length);
      if (shown.length) out.push(`<p style="${P}">${shown.map(inline).join("<br>")}</p>`);
    }
  }
  const header = o.logoUrl
    ? `<img src="${o.logoUrl}" alt="${esc(o.brand)}" height="26" style="display:block;height:26px;width:auto;border:0">`
    : `<span style="font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#ffffff">${esc(o.brand)}</span>`;
  const button = o.cta ? `<table role="presentation" cellspacing="0" cellpadding="0" align="left" style="margin:8px 0 22px"><tr><td style="background:#17171c"><a href="${o.cta.url}" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${esc(o.cta.label)}</a></td></tr></table>` : "";
  const foot = footer.length
    ? footer.map((l) => { const m = /^(.*?):\s*(https?:\/\/\S+)$/.exec(l); return m ? `<a href="${m[2]}" style="color:#7a7a86;text-decoration:underline">${esc(m[1])}</a>` : esc(l); }).join(" &nbsp;·&nbsp; ")
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#ffffff;-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ffffff"><tr><td align="left" style="padding:26px 12px;text-align:left">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" align="left" style="max-width:560px;width:100%;background:#ffffff;text-align:left;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
<tr><td style="background:#ffffff;padding:24px 28px 8px;text-align:left">${header}</td></tr>
<tr><td style="padding:28px 28px 10px">${out.join("")}${button}</td></tr>
<tr><td style="padding:6px 28px 26px;font-size:12.5px;line-height:1.7;color:#7a7a86;border-top:1px solid #efeee9">
<div style="padding-top:16px">${footer.length ? foot : ""}${footer.length ? "<br>" : ""}Sent by ${esc(o.brand)}${o.unsubscribeUrl && !footer.length ? ` &nbsp;·&nbsp; <a href="${o.unsubscribeUrl}" style="color:#7a7a86;text-decoration:underline">Unsubscribe</a>` : ""}</div></td></tr>
</table></td></tr></table></body></html>`;
}
