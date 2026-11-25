// pdf.js needs its worker, character maps and standard fonts as static files. Copy them from the
// installed package so the served assets always match the installed version.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
const out = path.join(process.cwd(), "public", "pdfjs");

if (!existsSync(path.join(root, "build", "pdf.worker.min.mjs"))) throw new Error("pdfjs-dist worker not found");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(root, "build", "pdf.worker.min.mjs"), path.join(out, "pdf.worker.min.mjs"));
cpSync(path.join(root, "cmaps"), path.join(out, "cmaps"), { recursive: true });
cpSync(path.join(root, "standard_fonts"), path.join(out, "standard_fonts"), { recursive: true });
console.log("pdf.js assets copied to public/pdfjs");
