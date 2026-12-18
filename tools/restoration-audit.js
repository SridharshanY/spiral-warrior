// Inventory direct dispatcher branches. This cannot establish gameplay correctness.
const fs = require("node:fs");
const path = require("node:path");
const { Logic } = require("../server/proto");
const source = fs.readFileSync(path.join(__dirname, "../server/server.js"), "utf8");
const requests = Object.entries(Logic.ERequestTypes)
  .filter(([name]) => name.startsWith("ECS_"))
  .sort((a, b) => a[1] - b[1]);
const branches = new Set(Array.from(
  source.matchAll(/\bprotoId\s*===\s*Logic\.ERequestTypes\.(ECS_\w+)/g),
  match => match[1]
));
if (!requests.length || !branches.has("ECS_LoginNode")) {
  throw new Error("Check the protocol definitions and dispatcher pattern before using this inventory.");
}
const missing = requests.filter(([name]) => !branches.has(name));
console.log(`${requests.length} client requests | ${requests.length - missing.length} direct branches | ${missing.length} without a direct branch`);
console.log("Direct branches may be partial or empty. Check alternate routing before declaring a feature missing.");
for (const [name, id] of requests) {
  console.log([id, name, branches.has(name) ? "direct" : "review"].join("\t"));
}
