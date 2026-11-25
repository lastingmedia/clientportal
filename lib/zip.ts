import { crc32 } from "node:zlib";

// `read` loads a small file whole; `open` streams a big one (video) piece by piece, so memory stays flat.
export type ZipEntry = { name: string; read?: () => Promise<Buffer | null>; open?: () => Promise<AsyncIterable<Buffer> | null> };

const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

// A streaming "store" (no compression) zip: images and PDFs are already compressed, so storing is fast and
// keeps memory to one file at a time. Sizes and checksums follow each file (data descriptors).
export function zipStream(entries: ZipEntry[]): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0, i = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const push = (c: ReadableStreamDefaultController<Uint8Array>, b: Buffer) => { c.enqueue(new Uint8Array(b)); offset += b.length; };
  let cur: { it: AsyncIterator<Buffer>; name: Buffer; crc: number; size: number; start: number } | null = null;
  const finish = (c: ReadableStreamDefaultController<Uint8Array>, e: NonNullable<typeof cur>) => {
    push(c, Buffer.concat([u32(0x08074b50), u32(e.crc), u32(e.size), u32(e.size)]));
    central.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0x0808), u16(0), u16(dosTime), u16(dosDate), u32(e.crc), u32(e.size), u32(e.size), u16(e.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(e.start), e.name]));
  };
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      if (cur) {
        const n = await cur.it.next();
        if (n.done) { finish(c, cur); cur = null; return; }
        cur.crc = crc32(n.value, cur.crc); cur.size += n.value.length;
        push(c, n.value);
        return;
      }
      if (i < entries.length) {
        const e = entries[i++];
        let it: AsyncIterator<Buffer> | null = null;
        if (e.open) it = (await e.open())?.[Symbol.asyncIterator]() ?? null;
        else { const data = await e.read?.(); if (data) it = (async function* () { yield data; })(); }
        if (!it) return; // vanished since the list was made: skip it
        const name = Buffer.from(e.name, "utf8");
        cur = { it, name, crc: 0, size: 0, start: offset };
        push(c, Buffer.concat([u32(0x04034b50), u16(20), u16(0x0808), u16(0), u16(dosTime), u16(dosDate), u32(0), u32(0), u32(0), u16(name.length), u16(0), name]));
        return;
      }
      const cdStart = offset;
      for (const cd of central) push(c, cd);
      const cdSize = offset - cdStart;
      push(c, Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0)]));
      c.close();
    },
  });
}

// Keep a name safe inside a zip: no path tricks, no control characters.
export const safeEntryName = (s: string) => s.replace(/[\u0000-\u001f\u007f\\:*?"<>|]/g, "").replace(/\.\.+/g, ".").replace(/^\/+/, "").trim() || "file";
