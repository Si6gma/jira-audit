#!/usr/bin/env node
import { createInterface } from "readline";

const rl  = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

console.log("\nJira Audit Tool");
console.log("---------------");
console.log("  1. Pull fresh data from Jira");
console.log("  2. Analyze existing data\n");

const answer = (await ask("Choice: ")).trim();
rl.close();

if (answer === "1") {
  const { run } = await import("./src/pull.js");
  await run();
} else if (answer === "2") {
  const { run } = await import("./src/audit.js");
  run();
} else {
  console.error("Invalid choice. Enter 1 or 2.");
  process.exit(1);
}
