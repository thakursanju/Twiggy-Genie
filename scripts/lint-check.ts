import fs from "node:fs";
import path from "node:path";

const roots = ["packages", "apps/api/src", "scripts", "evals", "tests"];
const banned = [
  { re: /\beval\s*\(/, msg: "Avoid eval()" },
  { re: /TODO:\s*MANDATORY/i, msg: "Mandatory TODO left unresolved" },
];

let issues = 0;
function walk(dir: string) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".next" || entry.name === "lint-check.ts") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name)) {
      const content = fs.readFileSync(full, "utf8");
      for (const b of banned) {
        if (b.re.test(content)) {
          console.error(`LINT: ${full}: ${b.msg}`);
          issues++;
        }
      }
    }
  }
}

for (const r of roots) walk(path.resolve(process.cwd(), r));
if (issues > 0) {
  console.error(`Lint found ${issues} issue(s).`);
  process.exit(1);
}
console.log("Lint check passed with 0 issues.");
