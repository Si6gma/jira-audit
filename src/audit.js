import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { analyzeProject, NOW } from "./analyze.js";
import { generateMarkdownReport, generateFullReport } from "./reports.js";

export function run() {
  process.stdout.write("Reading raw/jira-raw-data.json... ");
  const raw = JSON.parse(readFileSync("raw/jira-raw-data.json", "utf8"));
  console.log("done.");

  const {
    projects, boardsByProject, boardsServedByProject,
    issuesByProject, foundFromBoards, projectVersions, projectComponents,
  } = raw;

  const effectiveBoardsFor = (key) =>
    boardsServedByProject?.[key] ?? boardsByProject?.[key] ?? [];

  process.stdout.write(`Analysing ${projects.length} projects... `);
  const results = [];
  for (const p of projects) {
    const issues  = issuesByProject[p.key] ?? [];
    const pBoards = effectiveBoardsFor(p.key);
    try {
      results.push(analyzeProject(issues, p, projectVersions[p.key] ?? [], projectComponents[p.key] ?? [], pBoards));
    } catch (e) {
      results.push({ key: p.key, name: p.name, error: e.message });
    }
  }
  console.log("done.");

  const ok           = results.filter(r => !r.error);
  const withBoard    = ok.filter(r => r.boards?.length > 0);
  const withoutBoard = ok.filter(r => r.boards?.length === 0);

  const meta = {
    generatedAt:                NOW.toISOString(),
    totalProjects:              projects.length,
    projectsWithBoards:         withBoard.length,
    projectsWithoutBoards:      withoutBoard.length,
    projectsOnCrossProjectBoards: withoutBoard.filter(r => r.total > 0 && foundFromBoards.includes(r.key)).length,
    projectsWithDirectIssues:   withoutBoard.filter(r => r.total > 0 && !foundFromBoards.includes(r.key)).length,
    emptyProjects:              withoutBoard.filter(r => r.total === 0).length,
    totalIssues:                ok.reduce((s, r) => s + r.total, 0),
    totalOpen:                  ok.reduce((s, r) => s + (r.open ?? 0), 0),
    totalClosed:                ok.reduce((s, r) => s + (r.closed ?? 0), 0),
  };

  const output = {
    meta,
    projects: ok,
    noBoardProjects: withoutBoard.map(r => ({
      key: r.key, name: r.name, total: r.total,
      isEmpty: r.isEmpty, isDead: r.isDead,
      source: r.total > 0
        ? (foundFromBoards.includes(r.key) ? "crossProjectBoard" : "directSearch")
        : "empty",
    })),
  };

  const dateSlug = NOW.toISOString().slice(0, 10);
  const outDir   = join("reports", dateSlug);
  mkdirSync(outDir, { recursive: true });

  process.stdout.write(`Writing reports to ${outDir}/... `);
  writeFileSync(join(outDir, "jira-audit-data.json"), JSON.stringify(output, null, 2));
  generateMarkdownReport(results, meta, outDir);
  generateFullReport(results, meta, foundFromBoards, outDir);
  console.log("done.");
}

