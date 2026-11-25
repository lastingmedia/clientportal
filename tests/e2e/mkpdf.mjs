import { createRequire } from "node:module";
const { PDFDocument, StandardFonts, rgb } = createRequire((process.env.APP_DIR || process.cwd()) + "/")("pdf-lib");
import fs from "node:fs";
const out = process.argv[2];
async function make(file, pages, boxFor, landscapePage) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica); // standard font, NOT embedded in the file
  for (let i = 1; i <= pages; i++) {
    const land = i === landscapePage;
    const page = doc.addPage(land ? [792, 612] : [612, 792]);
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(0.97, 0.97, 0.99) });
    page.drawText(`${file.toUpperCase()} - PAGE ${i}`, { x: 40, y: height - 70, size: 30, font, color: rgb(0.1, 0.1, 0.3) });
    page.drawText("The quick brown fox jumps over the lazy dog", { x: 40, y: height - 110, size: 14, font });
    const b = boxFor(i);
    page.drawRectangle({ x: b[0], y: height - b[1] - b[3], width: b[2], height: b[3], color: rgb(0.85, 0.2, 0.2) });
  }
  fs.writeFileSync(`${out}/${file}.pdf`, await doc.save());
}
await make("v1", 3, (i) => [100, 200, 160, 100], 0);
await make("v2", 4, (i) => [i === 2 ? 300 : 100, i === 2 ? 320 : 200, 160, 100], 3);
fs.writeFileSync(`${out}/notapdf.pdf`, "this is just a text file pretending to be a pdf");
fs.writeFileSync(`${out}/garbage.pdf`, "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n" + "x".repeat(200));
console.log(fs.readdirSync(out).filter(f => f.endsWith(".pdf")).map(f => f + " " + fs.statSync(`${out}/${f}`).size).join("\n"));
