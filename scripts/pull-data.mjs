#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runDataPull } from "../src/lib/pullCore.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const dataDir = path.join(projectRoot, "public", "data");

const args = process.argv.slice(2);
const isInitial = args.includes("--initial");
const setArgIdx = args.indexOf("--sets");
const onlySets =
  setArgIdx !== -1 && args[setArgIdx + 1]
    ? args[setArgIdx + 1].split(",").map((s) => s.trim()).filter(Boolean)
    : null;

const mode = isInitial ? "initial" : "incremental";

console.log(`=== Draft Pick Quiz Data Pull (${mode}) ===`);
console.log(`Target directory: ${dataDir}`);

runDataPull({
  dataDir,
  mode,
  onlySets,
  writeToDisk: true,
  log: (msg) => console.log(msg),
})
  .then((res) => {
    console.log(
      `\nDone! Updated ${res.updatedCodes.length} set(s): ${res.updatedCodes.join(", ") || "none"}`
    );
    if (res.newlyDetected.length > 0) {
      console.log(`Newly detected sets: ${res.newlyDetected.join(", ")}`);
    }
    console.log(`Total Standard sets in catalog: ${res.catalog.sets.length}`);
  })
  .catch((err) => {
    console.error("Pull failed:", err);
    process.exit(1);
  });
