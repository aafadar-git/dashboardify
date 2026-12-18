// Builds the Cloudflare Workers bundle:
//   1. bun run build            — build the client into client/dist
//   2. node worker/gen-assets.mjs — inline client/dist into the Worker
//   3. bun build                — bundle worker/src/index.ts (the same
//      actions/schema/platform code the Bun server runs) into
//      worker/dist/worker.js, the single module the deploy uploads.

import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function run(cmd, args) {
  console.log(`$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { cwd: ROOT, stdio: "inherit" });
}

run("bun", ["run", "build"]);
run("node", ["worker/gen-assets.mjs"]);
run("bun", [
  "build",
  "worker/src/index.ts",
  "--target",
  "browser",
  "--minify",
  "--outfile",
  "worker/dist/worker.js",
]);
console.log("Worker bundle ready: worker/dist/worker.js");
