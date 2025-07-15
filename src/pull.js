import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnv(p) {
  try {
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v   = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!(k in process.env)) process.env[k] = v;
    }
  } catch {}
}
loadEnv(resolve(__dirname, "..", ".env"));

const BASE = process.env.JIRA_BASE_URL;
const AUTH = Buffer.from(`${process.env.JIRA_USERNAME}:${process.env.JIRA_API_TOKEN}`).toString("base64");
const H    = { Authorization: `Basic ${AUTH}`, Accept: "application/json" };

async function get(path, params = {}) {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: H });
  if (!res.ok) { const e = new Error(`${res.status} ${path}`); e.status = res.status; throw e; }
  return res.json();
}

async function getAllPages(path, params = {}, key = "values") {
  const items = [];
  let startAt = 0;
  while (true) {
    const d = await get(path, { ...params, startAt, maxResults: 100 });
    items.push(...(d[key] ?? d));
    if (d.isLast || startAt + (d.maxResults ?? 100) >= (d.total ?? items.length)) break;
    startAt += 100;
  }
  return items;
}

const ISSUE_FIELDS = [
  "project",
  "summary", "status", "issuetype", "created", "updated", "resolutiondate",
  "assignee", "reporter", "priority", "duedate", "labels", "components",
  "fixVersions", "versions", "timespent", "timeoriginalestimate", "timeestimate",
  "description", "attachment", "comment", "worklog", "watches", "votes",
  "subtasks", "parent", "environment",
  "issuelinks",
  "customfield_10011",
  "customfield_10014",
  "customfield_10020",
].join(",");

async function getBoardIssues(boardId) {
  const all = [];
  let startAt = 0;
  while (true) {
    const d = await get(`/rest/agile/1.0/board/${boardId}/issue`, {
      startAt, maxResults: 100, fields: ISSUE_FIELDS, expand: "changelog",
    });
    all.push(...d.issues);
    if (startAt + d.maxResults >= d.total) break;
    startAt += 100;
  }
  return all;
}

async function getProjectVersions(key) {
  try { return await get(`/rest/api/3/project/${key}/versions`); }
  catch { return []; }
}

async function getProjectComponents(key) {
  try { return await get(`/rest/api/3/project/${key}/components`); }
  catch { return []; }
}

async function searchProjectIssues(key) {
  const all = [];
  let nextPageToken = null;
  while (true) {
    const params = {
      jql: `project=${key}`,
      maxResults: 100,
      fields: ISSUE_FIELDS,
      expand: "changelog",
    };
    if (nextPageToken) params.nextPageToken = nextPageToken;
    const d = await get("/rest/api/3/search/jql", params);
    all.push(...d.issues);
    if (d.isLast) break;
    nextPageToken = d.nextPageToken;
    if (!nextPageToken) break;
  }
  return all;
}

export async function run() {
  const me = await get("/rest/api/3/myself");
  console.log(`Authenticated as: ${me.displayName} <${me.emailAddress}>`);

  console.log("Fetching projects and boards...");
  const [projects, boards] = await Promise.all([
    getAllPages("/rest/api/3/project/search", { expand: "description" }),
    getAllPages("/rest/agile/1.0/board", {}, "values"),
  ]);
  console.log(`${projects.length} projects, ${boards.length} boards`);

  const boardsByProject = {};
  for (const b of boards) {
    const key = b.location?.projectKey;
    if (!key) continue;
    if (!boardsByProject[key]) boardsByProject[key] = [];
    boardsByProject[key].push(b);
  }

  // Phase 1: pull issues from every board, track which projects each board actually serves
  console.log("\nPhase 1: Fetching issues from all boards...");
  const globalIssueMap = new Map();
  const boardsServedByProject = {};
  for (let i = 0; i < boards.length; i++) {
    const b = boards[i];
    process.stdout.write(`  [${i + 1}/${boards.length}] board ${b.id} (${b.name})...`);
    try {
      const issues = await getBoardIssues(b.id);
      const projectsHit = new Set();
      for (const issue of issues) {
        globalIssueMap.set(issue.key, issue);
        const pKey = issue.fields.project?.key;
        if (pKey) projectsHit.add(pKey);
      }
      for (const pKey of projectsHit) {
        if (!boardsServedByProject[pKey]) boardsServedByProject[pKey] = [];
        if (!boardsServedByProject[pKey].find(x => x.id === b.id)) {
          boardsServedByProject[pKey].push({ id: b.id, name: b.name, type: b.type });
        }
      }
      console.log(` ${issues.length} issues`);
    } catch (e) {
      console.log(` ERROR: ${e.message}`);
    }
  }

  const issuesByProject = {};
  for (const issue of globalIssueMap.values()) {
    const pKey = issue.fields.project?.key;
    if (!pKey) continue;
    if (!issuesByProject[pKey]) issuesByProject[pKey] = [];
    issuesByProject[pKey].push(issue);
  }

  const foundFromBoards = Object.keys(issuesByProject);
  console.log(`\nFound issues from ${foundFromBoards.length} distinct projects via board scan.`);

  // Phase 1.5: direct board lookup for projects still with no detected board
  const stillNoBoard = projects.filter(p => !boardsServedByProject[p.key]);
  if (stillNoBoard.length) {
    console.log(`\nPhase 1.5: Direct board lookup for ${stillNoBoard.length} projects with no detected board...`);
    for (const p of stillNoBoard) {
      try {
        const found = await getAllPages("/rest/agile/1.0/board", { projectKeyOrId: p.key }, "values");
        if (found.length) {
          boardsServedByProject[p.key] = found.map(b => ({ id: b.id, name: b.name, type: b.type }));
          process.stdout.write(`  ${p.key}: found ${found.length} board(s) [${found.map(b => b.type).join(",")}]\n`);
        }
      } catch { /* project may have no board */ }
    }
  }

  // Phase 2: JQL backfill for projects still missing issues
  const noBoardProjects = projects.filter(p => !boardsByProject[p.key]);
  const needBackfill    = noBoardProjects.filter(p => !issuesByProject[p.key]);

  if (needBackfill.length) {
    console.log(`\nPhase 2: Backfilling ${needBackfill.length} projects with direct JQL search...`);
    for (let i = 0; i < needBackfill.length; i++) {
      const p = needBackfill[i];
      process.stdout.write(`  [${i + 1}/${needBackfill.length}] ${p.key}...`);
      try {
        const issues = await searchProjectIssues(p.key);
        issuesByProject[p.key] = issues;
        console.log(` ${issues.length} issues${issues.length === 0 ? " (empty)" : " (orphan)"}`);
      } catch (e) {
        console.log(` ERROR: ${e.message}`);
      }
    }
  }

  // Phase 3: versions and components
  console.log("\nPhase 3: Fetching versions and components...");
  const projectVersions    = {};
  const projectComponents  = {};
  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    process.stdout.write(`  [${i + 1}/${projects.length}] ${p.key}...`);
    try {
      const [versions, components] = await Promise.all([
        getProjectVersions(p.key),
        getProjectComponents(p.key),
      ]);
      projectVersions[p.key]   = versions;
      projectComponents[p.key] = components;
      console.log(` ${versions.length} versions, ${components.length} components`);
    } catch (e) {
      console.log(` ERROR: ${e.message}`);
      projectVersions[p.key]   = [];
      projectComponents[p.key] = [];
    }
  }

  const totalIssues = Object.values(issuesByProject).reduce((s, arr) => s + arr.length, 0);
  const raw = {
    meta: {
      pulledAt: new Date().toISOString(),
      totalProjects: projects.length,
      totalBoards: boards.length,
      totalIssues,
    },
    projects,
    boards,
    boardsByProject,
    boardsServedByProject,
    issuesByProject,
    foundFromBoards,
    projectVersions,
    projectComponents,
  };

  mkdirSync("raw", { recursive: true });
  writeFileSync("raw/jira-raw-data.json", JSON.stringify(raw));
  console.log(`\nRaw snapshot saved to raw/jira-raw-data.json (${totalIssues.toLocaleString()} issues)`);
}

