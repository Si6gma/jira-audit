import { writeFileSync } from "fs";
import { join } from "path";
import { pct, NOW } from "./analyze.js";

function bar(n, max, w = 16) {
  const f = max > 0 ? Math.round((n / max) * w) : 0;
  return "█".repeat(f) + "░".repeat(w - f);
}

function dueLabel(days) {
  if (days === null) return "";
  if (days < -30) return `🔴 OVERDUE >${Math.abs(days)}d`;
  if (days < 0)   return `🔴 OVERDUE ${Math.abs(days)}d`;
  if (days === 0) return "🟠 DUE TODAY";
  if (days <= 7)  return `🟠 ${days}d`;
  if (days <= 30) return `🟡 ${days}d`;
  return `🟢 ${days}d`;
}

export function generateFullReport(results, meta, foundFromBoards, outDir = ".") {
  const ok = results.filter(r => !r.isEmpty && !r.error);

  const totalIssues    = ok.reduce((s, r) => s + r.total, 0);
  const totalOpen      = ok.reduce((s, r) => s + (r.open ?? 0), 0);
  const totalClosed    = ok.reduce((s, r) => s + (r.closed ?? 0), 0);
  const totalStale     = ok.reduce((s, r) => s + r.staleOpen, 0);
  const totalUnassigned = ok.reduce((s, r) => s + r.unassignedOpen, 0);
  const totalOverdue   = ok.reduce((s, r) => s + r.overdueOpen, 0);
  const totalComments  = ok.reduce((s, r) => s + r.totalComments, 0);
  const totalAttach    = ok.reduce((s, r) => s + r.totalAttachments, 0);
  const totalReopens   = ok.reduce((s, r) => s + r.actualReopens, 0);
  const totalCarried   = ok.reduce((s, r) => s + r.carriedOver, 0);
  const totalDeadline  = ok.reduce((s, r) => s + r.openWithDueDate, 0);
  const totalOverdueDl = ok.reduce((s, r) => s + r.overdueCount, 0);
  const dead   = ok.filter(r => r.isDead);
  const active = ok.filter(r => !r.isDead);
  const sorted = [...ok].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));

  let md = `# Jira Full Audit\n\n`;
  md += `**Generated:** ${NOW.toISOString().replace("T", " ").slice(0, 19)}  \n`;
  md += `**Instance:** ${meta.totalProjects} projects · ${meta.projectsWithBoards} with boards  \n\n`;
  md += `---\n\n`;

  md += `## Org-Wide Totals\n\n`;
  md += `| Metric | Value |\n|--------|-------|\n`;
  md += `| Total issues | ${totalIssues.toLocaleString()} |\n`;
  md += `| Open | ${totalOpen.toLocaleString()} (${pct(totalOpen, totalIssues)}) |\n`;
  md += `| Closed | ${totalClosed.toLocaleString()} (${pct(totalClosed, totalIssues)}) |\n`;
  md += `| Stale open (>30d) | ${totalStale.toLocaleString()} (${pct(totalStale, totalOpen)} of open) |\n`;
  md += `| Unassigned open | ${totalUnassigned.toLocaleString()} (${pct(totalUnassigned, totalOpen)} of open) |\n`;
  md += `| Overdue (past due date) | ${totalOverdue.toLocaleString()} |\n`;
  md += `| Open with due dates | ${totalDeadline.toLocaleString()} |\n`;
  md += `| Overdue deadlines | ${totalOverdueDl.toLocaleString()} |\n`;
  md += `| Total comments | ${totalComments.toLocaleString()} |\n`;
  md += `| Total attachments | ${totalAttach.toLocaleString()} |\n`;
  md += `| Actual re-opens | ${totalReopens.toLocaleString()} |\n`;
  md += `| Sprint carry-overs | ${totalCarried.toLocaleString()} |\n`;
  md += `| Inactive projects (>90d) | ${dead.length} / ${ok.length} |\n`;
  md += `| Active projects | ${active.length} / ${ok.length} |\n\n`;

  md += `## Discipline Indicators\n\n`;
  md += `| Feature | Projects Using It |\n|---------|-------------------|\n`;
  md += `| Time estimates | ${ok.filter(r => r.estimateCoverage !== "—" && r.estimateCoverage !== "0%").length} / ${ok.length} |\n`;
  md += `| Descriptions | ${ok.filter(r => r.descCoverage !== "—" && r.descCoverage !== "0%").length} / ${ok.length} |\n`;
  md += `| Labels | ${ok.filter(r => r.uniqueLabels > 0).length} / ${ok.length} |\n`;
  md += `| Components | ${ok.filter(r => r.topComponents.length > 0).length} / ${ok.length} |\n`;
  md += `| Fix versions | ${ok.filter(r => r.fixVersionCoverage !== "—" && r.fixVersionCoverage !== "0%").length} / ${ok.length} |\n`;
  md += `| Worklogs | ${ok.filter(r => r.worklogCoverage !== "—" && r.worklogCoverage !== "0%").length} / ${ok.length} |\n`;
  md += `| Due dates | ${ok.filter(r => r.withDue > 0).length} / ${ok.length} |\n`;
  md += `| Subtasks | ${ok.filter(r => r.withSubtasks > 0).length} / ${ok.length} |\n`;
  md += `| Issue links | ${ok.filter(r => r.totalLinks > 0).length} / ${ok.length} |\n`;
  md += `| Epics | ${ok.filter(r => r.uniqueEpics > 0).length} / ${ok.length} |\n`;
  md += `| Sprints | ${ok.filter(r => r.sprintsInUse > 0).length} / ${ok.length} |\n\n`;

  md += `## Per-Project Detail\n\n`;

  for (const r of sorted) {
    const boardInfo = r.boards?.length > 0
      ? r.boards.map(b => b.type).join(", ")
      : foundFromBoards.includes(r.key) ? "cross-project board" : "none";

    md += `---\n\n`;
    md += `### ${r.key} — ${r.name}${r.isDead ? " _(inactive)_" : ""}\n\n`;
    md += `**Board:** ${boardInfo} · **Age:** ${r.projectAgeDays}d (${r.oldestIssue} → ${r.newestIssue})  \n\n`;

    md += `#### Volume & Health\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Total / Open / Closed | ${r.total} / ${r.open} / ${r.closed} |\n`;
    md += `| Closure rate | ${r.closureRate} |\n`;
    md += `| Last activity | ${r.lastUpdated} |\n`;
    md += `| Stale open (>30d) | ${r.staleOpen} (${r.staleRate} of open) |\n`;
    md += `| Unassigned open | ${r.unassignedOpen} (${pct(r.unassignedOpen, r.open)} of open) |\n`;
    md += `| Avg age of open issues | ${r.avgOpenAge}d |\n`;
    md += `| Actual re-opens | ${r.actualReopens} |\n`;
    md += `| Sprint carry-overs | ${r.carriedOver} |\n\n`;

    if (r.open > 0) {
      md += `**Open age distribution:** <7d: ${r.ageDistribution.under7} · 7–30d: ${r.ageDistribution["7to30"]} · 30–90d: ${r.ageDistribution["30to90"]} · 90d–1yr: ${r.ageDistribution["90to365"]} · >1yr: ${r.ageDistribution.over365}  \n\n`;
    }

    md += `#### Velocity\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Created last 30d / 90d | ${r.createdLast30} / ${r.createdLast90} |\n`;
    md += `| Resolved last 30d / 90d | ${r.resolvedLast30} / ${r.resolvedLast90} |\n`;
    md += `| Avg resolved / month | ${r.avgResolvedPerMonth} |\n`;
    md += `| Avg status transitions / issue | ${r.avgStatusTransitions} |\n`;
    if (r.avgTimeToFirstAction !== null) md += `| Avg time to first action | ${r.avgTimeToFirstAction}d |\n`;
    md += `\n`;

    if (r.avgResolutionDays !== null) {
      md += `#### Resolution & Cycle Time\n\n`;
      md += `| Metric | Avg | Median | P90 |\n|--------|-----|--------|-----|\n`;
      md += `| Resolution (created→done) | ${r.avgResolutionDays}d | ${r.medianResolutionDays}d | ${r.p90ResolutionDays}d |\n`;
      if (r.avgCycleTime !== null)
        md += `| Cycle time (active→done) | ${r.avgCycleTime}d | ${r.medianCycleTime}d | ${r.p90CycleTime}d |\n`;
      md += `\n`;
    }

    if (r.topStatusDestinations.length) {
      md += `**Status flow (top destinations):** ${r.topStatusDestinations.map(([s, c]) => `${s} (${c})`).join(" · ")}  \n\n`;
    }

    md += `#### Due Dates & Deadlines\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Issues with due date | ${r.withDue} (${r.dueDateCoverage}) |\n`;
    md += `| Open with due date | ${r.openWithDueDate} |\n`;
    md += `| Overdue open | ${r.overdueOpen} |\n`;
    md += `| Due within 7d | ${r.dueWithin7d} |\n`;
    md += `| Due within 30d | ${r.dueWithin30d} |\n`;
    md += `| Due later | ${r.dueLater} |\n`;
    md += `| On-time delivery rate | ${r.onTimeRate} |\n\n`;

    if (r.deadlineIssues.length > 0) {
      md += `**Open deadline issues:**\n\n`;
      md += `| Key | Due Date | Assignee | Summary |\n|-----|----------|----------|---------|\n`;
      for (const d of r.deadlineIssues.slice(0, 10)) {
        md += `| ${d.key} | ${d.dueDate} | ${d.assignee.slice(0, 30)} | ${d.summary.slice(0, 50)} |\n`;
      }
      if (r.deadlineIssues.length > 10) md += `\n_...and ${r.deadlineIssues.length - 10} more_\n`;
      md += `\n`;
    }

    md += `#### People\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Unique assignees / reporters | ${r.uniqueAssignees} / ${r.uniqueReporters} |\n`;
    md += `| Top assignee's share | ${r.topAssigneeShare} |\n\n`;
    if (r.topWorkload.length)  md += `**Open workload (top 5):** ${r.topWorkload.map(([n, c]) => `${n} (${c})`).join(" · ")}  \n`;
    if (r.topAssignees.length) md += `**All-time top assignees:** ${r.topAssignees.map(([n, c]) => `${n} (${c})`).join(" · ")}  \n`;
    if (r.topReporters.length) md += `**Top reporters:** ${r.topReporters.map(([n, c]) => `${n} (${c})`).join(" · ")}  \n`;
    md += `\n`;

    if (Object.keys(r.byType).length) {
      md += `#### Issue Types\n\n`;
      md += `| Type | Count | Closure Rate |\n|------|-------|--------------|\n`;
      for (const [t, c] of Object.entries(r.byType).sort((a, b) => b[1] - a[1])) {
        md += `| ${t} | ${c} | ${r.closureByType[t]?.rate ?? "—"} |\n`;
      }
      md += `\n`;
    }

    if (Object.keys(r.byPriority).length) {
      md += `#### Priority\n\n`;
      md += `| Priority | Count |\n|----------|-------|\n`;
      for (const [p, c] of Object.entries(r.byPriority).sort((a, b) => b[1] - a[1]))
        md += `| ${p} | ${c} |\n`;
      md += `\n`;
    }

    md += `#### Labels, Components & Releases\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Label coverage | ${r.labelCoverage} (${r.uniqueLabels} unique) |\n`;
    md += `| Component coverage | ${r.componentCoverage} (${r.totalComponents} defined) |\n`;
    md += `| Versions | ${r.totalVersions} total (${r.releasedVersions} released, ${r.unreleasedVersions} unreleased) |\n`;
    md += `| Fix version coverage | ${r.fixVersionCoverage} |\n\n`;
    if (r.topLabels.length)     md += `**Top labels:** ${r.topLabels.map(([l, c]) => `${l} (${c})`).join(" · ")}  \n\n`;
    if (r.topComponents.length) md += `**Top components:** ${r.topComponents.map(([n, c]) => `${n} (${c})`).join(" · ")}  \n\n`;

    if (r.uniqueEpics > 0) {
      md += `#### Epics\n\n`;
      md += `Epic coverage: ${r.epicCoverage} (${r.uniqueEpics} unique epics)  \n`;
      if (r.topEpics.length) md += `**Top epics:** ${r.topEpics.map(([e, c]) => `${e} (${c})`).join(" · ")}  \n`;
      md += `\n`;
    }

    if (r.sprintsInUse > 0) {
      md += `#### Sprints\n\n`;
      md += `| Metric | Value |\n|--------|-------|\n`;
      md += `| Sprint coverage | ${r.sprintCoverage} (${r.sprintsInUse} sprints) |\n`;
      md += `| In active sprint | ${r.inActiveSprint} |\n`;
      md += `| In future sprint | ${r.inFutureSprint} |\n`;
      md += `| Carried over | ${r.carriedOver} |\n\n`;
    }

    md += `#### Issue Links\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Link coverage | ${r.linkCoverage} (${r.totalLinks} total) |\n`;
    md += `| Blocked by | ${r.blockedByCount} |\n`;
    md += `| Blocks others | ${r.blocksOthersCount} |\n`;
    md += `| Duplicates | ${r.duplicateLinks} |\n`;
    md += `| Cross-project | ${r.crossProjectLinkCount} |\n\n`;

    md += `#### Time Tracking & Quality\n\n`;
    md += `| Metric | Value |\n|--------|-------|\n`;
    md += `| Estimate coverage | ${r.estimateCoverage} |\n`;
    md += `| Time log coverage | ${r.loggingCoverage} |\n`;
    md += `| Worklog coverage | ${r.worklogCoverage} |\n`;
    md += `| Total time logged | ${r.totalLogged} |\n`;
    md += `| Estimate accuracy | ${r.avgAccuracy} |\n`;
    md += `| Description coverage | ${r.descCoverage} |\n`;
    md += `| Open without description | ${r.openNoDesc} |\n`;
    md += `| Avg comments / issue | ${r.avgComments} (max: ${r.maxComments}, total: ${r.totalComments}) |\n`;
    md += `| Zero-comment rate | ${r.zeroCommentRate} |\n`;
    md += `| Attachment coverage | ${r.attachmentCoverage} (${r.totalAttachments} total) |\n`;
    md += `| Avg watchers / issue | ${r.avgWatchers} (max: ${r.maxWatchers}) |\n`;
    md += `| Total votes | ${r.totalVotes} |\n`;
    md += `| Issues with subtasks | ${r.withSubtasks} (${r.totalSubtasks} subtasks) |\n`;
    md += `| Child issues | ${r.childIssues} |\n\n`;
  }

  writeFileSync(join(outDir, "full-jira-audit.md"), md);
}

export function generateMarkdownReport(results, meta, outDir = ".") {
  const ok     = results.filter(r => !r.error);
  const sorted = [...ok].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));

  const totalIssues     = ok.reduce((s, r) => s + r.total, 0);
  const totalOpen       = ok.reduce((s, r) => s + (r.open ?? 0), 0);
  const totalClosed     = ok.reduce((s, r) => s + (r.closed ?? 0), 0);
  const totalUnassigned = ok.reduce((s, r) => s + (r.unassignedOpen ?? 0), 0);
  const totalOverdue    = ok.reduce((s, r) => s + (r.overdueCount ?? 0), 0);
  const totalStale      = ok.reduce((s, r) => s + (r.staleOpen ?? 0), 0);

  let md = `# Jira Audit Report\n\n`;
  md += `**Generated:** ${meta.generatedAt.replace("T", " ").slice(0, 19)}  \n`;
  md += `**Projects:** ${meta.totalProjects} total · ${meta.projectsWithBoards} with boards · ${meta.projectsWithoutBoards} without boards  \n`;
  md += `**Issues:** ${totalIssues.toLocaleString()} total · ${totalOpen.toLocaleString()} open · ${totalClosed.toLocaleString()} closed  \n`;
  md += `**Unassigned open:** ${totalUnassigned.toLocaleString()} · **Overdue:** ${totalOverdue.toLocaleString()} · **Stale (>30d):** ${totalStale.toLocaleString()}  \n\n`;
  md += `---\n\n`;

  md += `## All Projects\n\n`;
  md += `Sorted by total issue count descending.\n\n`;
  md += `| Key | Name | Total | Open | Closed | Unassigned | Overdue | Stale | Board Types | Last Updated | Active |\n`;
  md += `|-----|------|-------|------|--------|------------|---------|-------|-------------|--------------|--------|\n`;
  for (const r of sorted) {
    const boardTypes = (r.boardTypes ?? []).join(", ") || "—";
    const active     = r.isDead ? "No" : "Yes";
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.total} | ${r.open ?? 0} | ${r.closed ?? 0} | ${r.unassignedOpen ?? 0} | ${r.overdueCount ?? 0} | ${r.staleOpen ?? 0} | ${boardTypes} | ${r.lastUpdated} | ${active} |\n`;
  }
  md += `\n`;

  md += `## Resolution Time\n\n`;
  md += `Sorted by average resolution time descending (creation → close).\n\n`;
  md += `| Key | Name | Avg Resolution | Median Resolution | P90 Resolution | Avg Cycle Time | Median Cycle Time | P90 Cycle Time |\n`;
  md += `|-----|------|----------------|-------------------|----------------|----------------|-------------------|----------------|\n`;
  const byResolution = ok.filter(r => r.avgResolutionDays > 0).sort((a, b) => b.avgResolutionDays - a.avgResolutionDays);
  for (const r of byResolution) {
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.avgResolutionDays}d | ${r.medianResolutionDays}d | ${r.p90ResolutionDays}d | ${r.avgCycleTime > 0 ? r.avgCycleTime + "d" : "—"} | ${r.medianCycleTime > 0 ? r.medianCycleTime + "d" : "—"} | ${r.p90CycleTime > 0 ? r.p90CycleTime + "d" : "—"} |\n`;
  }
  md += `\n`;

  md += `## Overdue Deadlines\n\n`;
  md += `Projects with at least one overdue open issue, sorted by overdue count descending.\n\n`;
  md += `| Key | Name | Overdue | Open | % Overdue | Due in 7d | Due in 30d | Due Later |\n`;
  md += `|-----|------|---------|------|-----------|-----------|------------|----------|\n`;
  const byOverdue = ok.filter(r => r.overdueCount > 0).sort((a, b) => b.overdueCount - a.overdueCount);
  for (const r of byOverdue) {
    const p = r.open > 0 ? Math.round((r.overdueCount / r.open) * 100) + "%" : "—";
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.overdueCount} | ${r.open} | ${p} | ${r.dueWithin7d ?? 0} | ${r.dueWithin30d ?? 0} | ${r.dueLater ?? 0} |\n`;
  }
  md += `\n`;

  md += `## Ownership\n\n`;
  md += `Projects with unassigned open issues, sorted by unassigned count descending.\n\n`;
  md += `| Key | Name | Unassigned | Open | % Unassigned | Unique Assignees |\n`;
  md += `|-----|------|------------|------|--------------|------------------|\n`;
  const byUnassigned = ok.filter(r => r.unassignedOpen > 0).sort((a, b) => b.unassignedOpen - a.unassignedOpen);
  for (const r of byUnassigned) {
    const p = r.open > 0 ? Math.round((r.unassignedOpen / r.open) * 100) + "%" : "—";
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.unassignedOpen} | ${r.open} | ${p} | ${r.uniqueAssignees ?? 0} |\n`;
  }
  md += `\n`;

  md += `## Stale Open Issues\n\n`;
  md += `Projects with open issues untouched for >30 days, sorted by stale count descending.\n\n`;
  md += `| Key | Name | Stale Open | Total Open | Stale Rate |\n`;
  md += `|-----|------|------------|------------|------------|\n`;
  const byStale = ok.filter(r => r.staleOpen > 0).sort((a, b) => b.staleOpen - a.staleOpen);
  for (const r of byStale) {
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.staleOpen} | ${r.open} | ${r.staleRate} |\n`;
  }
  md += `\n`;

  md += `## Description Coverage\n\n`;
  md += `Projects with open issues, sorted by description coverage ascending.\n\n`;
  md += `| Key | Name | Description Coverage | Open Issues |\n`;
  md += `|-----|------|----------------------|-------------|\n`;
  const byDesc = ok.filter(r => r.open > 0).sort((a, b) => {
    const pa = parseFloat((a.descCoverage || "0").replace("%", ""));
    const pb = parseFloat((b.descCoverage || "0").replace("%", ""));
    return pa - pb;
  });
  for (const r of byDesc) {
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.descCoverage} | ${r.open} |\n`;
  }
  md += `\n`;

  md += `## Priority Distribution\n\n`;
  md += `All projects with issues, sorted by % Medium descending.\n\n`;
  md += `| Key | Name | % Medium | Highest | High | Medium | Low | Lowest | None | Total |\n`;
  md += `|-----|------|----------|---------|------|--------|-----|--------|------|-------|\n`;
  const byMedium = ok.filter(r => r.total > 0 && r.mediumPct != null).sort((a, b) => b.mediumPct - a.mediumPct);
  for (const r of byMedium) {
    const bp = r.byPriority ?? {};
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.mediumPct}% | ${bp["Highest"] ?? 0} | ${bp["High"] ?? 0} | ${bp["Medium"] ?? 0} | ${bp["Low"] ?? 0} | ${bp["Lowest"] ?? 0} | ${bp["None"] ?? 0} | ${r.total} |\n`;
  }
  md += `\n`;

  md += `## Estimation Coverage\n\n`;
  md += `Projects with open issues, sorted by estimate coverage ascending.\n\n`;
  md += `| Key | Name | Estimate Coverage | Open Issues |\n`;
  md += `|-----|------|-------------------|-------------|\n`;
  const byEstimate = ok.filter(r => r.open > 0).sort((a, b) => {
    const pa = parseFloat((a.estimateCoverage || "0").replace("%", ""));
    const pb = parseFloat((b.estimateCoverage || "0").replace("%", ""));
    return pa - pb;
  });
  for (const r of byEstimate) {
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.estimateCoverage} | ${r.open} |\n`;
  }
  md += `\n`;

  md += `## Issue Type Breakdown\n\n`;
  md += `All projects, sorted by total descending.\n\n`;
  md += `| Key | Name | Task | Bug | Story | Epic | Sub-task | Other | Total |\n`;
  md += `|-----|------|------|-----|-------|------|----------|-------|-------|\n`;
  for (const r of sorted.filter(r => r.total > 0)) {
    const bt    = r.byType ?? {};
    const other = Object.entries(bt)
      .filter(([t]) => !["Task", "Bug", "Story", "Epic", "Sub-task", "Subtask"].includes(t))
      .reduce((s, [, c]) => s + c, 0);
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${bt["Task"] ?? 0} | ${bt["Bug"] ?? 0} | ${bt["Story"] ?? 0} | ${bt["Epic"] ?? 0} | ${(bt["Sub-task"] ?? 0) + (bt["Subtask"] ?? 0)} | ${other} | ${r.total} |\n`;
  }
  md += `\n`;

  md += `## Inactive Projects With Open Issues\n\n`;
  md += `Projects with no activity in >90 days that still carry open issues, sorted by open count descending.\n\n`;
  md += `| Key | Name | Open | Total | Last Updated |\n`;
  md += `|-----|------|------|-------|--------------|\n`;
  const inactive = ok.filter(r => r.isDead && (r.open ?? 0) > 0).sort((a, b) => b.open - a.open);
  for (const r of inactive) {
    md += `| **${r.key}** | ${r.name.slice(0, 40)} | ${r.open} | ${r.total} | ${r.lastUpdated} |\n`;
  }
  md += `\n`;

  writeFileSync(join(outDir, "jira-audit-report.md"), md);
}
