import { readFileSync } from "node:fs";
const path = process.argv[2];
if (!path) { console.error("usage: node scripts/print-doc.js <file>"); process.exit(1); }
console.log(readFileSync(path, "utf8"));
