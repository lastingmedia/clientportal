// Generates the image fixtures the suites upload:  node mkfixtures.mjs <outdir>     (needs APP_DIR or cwd = project root)
import { createRequire } from "node:module";
import fs from "node:fs";
const sharp = createRequire((process.env.APP_DIR || process.cwd()) + "/")("sharp");
const out = process.argv[2] || ".";

// an RGB gradient with a white block, so versions are visibly different and thumbnails are recognisable
function gradient(w, h, box) {
  const buf = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, inBox = x >= box[0] && x < box[0] + box[2] && y >= box[1] && y < box[1] + box[3];
    buf[i] = inBox ? 255 : Math.round((255 * x) / w); buf[i + 1] = inBox ? 255 : Math.round((255 * y) / h); buf[i + 2] = inBox ? 255 : 160;
  }
  return sharp(buf, { raw: { width: w, height: h, channels: 3 } });
}
await gradient(800, 600, [100, 100, 200, 100]).png().toFile(`${out}/v1.png`);
await gradient(1000, 600, [300, 150, 200, 100]).png().toFile(`${out}/v2.png`);
await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 20, g: 120, b: 200 } } }).png().toFile(`${out}/big.png`);
await sharp({ create: { width: 300, height: 600, channels: 4, background: { r: 0, g: 200, b: 0, alpha: 0.5 } } }).png().toFile(`${out}/alpha.png`);
await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 200, g: 60, b: 60 } } }).jpeg().toFile(`${out}/thumb.jpg`);
fs.writeFileSync(`${out}/junk.png`, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("this is not a real png body".repeat(20))]));
fs.writeFileSync(`${out}/huge.jpg`, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), (await import("node:crypto")).randomBytes(3 * 1024 * 1024)]));
console.log("fixtures written to", out);
