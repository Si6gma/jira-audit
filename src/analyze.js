export const STALE_DAYS = 30;
export const DEAD_DAYS  = 90;
export const NOW        = new Date();

export const daysBetween = (a, b) =>
  Math.round(Math.abs(new Date(a) - new Date(b)) / 864e5);

export const daysAgo     = (d) => Math.round((NOW - new Date(d)) / 864e5);
export const daysFromNow = (d) => Math.round((new Date(d) - NOW) / 864e5);

export const pct   = (n, total) => total === 0 ? "—" : `${Math.round((n / total) * 100)}%`;
export const hours = (secs) => secs ? `${(secs / 3600).toFixed(1)}h` : "—";
export const top   = (map, n = 5) =>
  Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);

export function hasDescription(f) {
  if (!f.description) return false;
  const c = f.description.content;
  if (!c || c.length === 0) return false;
  return c.some(block => block.content?.some(t => t.text?.trim().length > 0));
}

export function parseSprints(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    const match = raw.match(/\{([^}]+)\}/g);
    if (!match) return [];
    return match.map(block => {
      const obj = {};
      for (const pair of block.slice(1, -1).split(",")) {
        const eq = pair.indexOf("=");
        if (eq > 0) obj[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
      }
      return { id: obj.id, name: obj.name, state: (obj.state ?? "").toLowerCase() };
    });
  }
  return [];
}

const DONE_STATUS_NAMES = new Set([
  "done", "resolved", "closed", "complete", "completed", "cancelled", "canceled", "released",
]);

export function analyzeProject(issues, project, versions, components, projectBoards) {
  const key   = project.key;
  const name  = project.name;
  const total = issues.length;

  if (total === 0) {
    return { key, name, total: 0, isEmpty: true, boards: projectBoards ?? [] };
  }

  const isDone = (i) => i.fields.status.statusCategory.key === "done";
  const isOpen = (i) => !isDone(i);
  const open   = issues.filter(isOpen);
  const closed = issues.filter(isDone);

  const cutoffStale = new Date(NOW - STALE_DAYS * 864e5);
  const cutoffDead  = new Date(NOW - DEAD_DAYS  * 864e5);
  const cut30       = new Date(NOW - 30 * 864e5);
  const cut90       = new Date(NOW - 90 * 864e5);

  const lastUpdated = issues.reduce((m, i) => {
    const d = new Date(i.fields.updated); return d > m ? d : m;
  }, new Date(0));
  const isDead = lastUpdated < cutoffDead;

  const createdDates = issues.map(i => new Date(i.fields.created)).sort((a, b) => a - b);
  const oldestIssue  = createdDates[0];
  const newestIssue  = createdDates[createdDates.length - 1];
  const projectAgeDays = daysBetween(oldestIssue, NOW);

  const createdLast30  = issues.filter(i => new Date(i.fields.created) >= cut30).length;
  const createdLast90  = issues.filter(i => new Date(i.fields.created) >= cut90).length;
  const resolvedLast30 = issues.filter(i => i.fields.resolutiondate && new Date(i.fields.resolutiondate) >= cut30).length;
  const resolvedLast90 = issues.filter(i => i.fields.resolutiondate && new Date(i.fields.resolutiondate) >= cut90).length;

  const monthsActive       = Math.max(1, projectAgeDays / 30);
  const avgResolvedPerMonth = (closed.length / monthsActive).toFixed(1);

  const staleOpen = open.filter(i => new Date(i.fields.updated) < cutoffStale).length;
  const staleRate = pct(staleOpen, open.length);

  const withResDate     = closed.filter(i => i.fields.resolutiondate);
  const resolutionTimes = withResDate.map(i => daysBetween(i.fields.created, i.fields.resolutiondate));
  const sortedRes       = [...resolutionTimes].sort((a, b) => a - b);
  const avgResolutionDays    = sortedRes.length ? Math.round(sortedRes.reduce((s, v) => s + v, 0) / sortedRes.length) : null;
  const medianResolutionDays = sortedRes.length ? sortedRes[Math.floor(sortedRes.length / 2)] : null;
  const p90ResolutionDays    = sortedRes.length ? sortedRes[Math.floor(sortedRes.length * 0.9)] : null;

  const withDue      = issues.filter(i => i.fields.duedate);
  const openWithDue  = open.filter(i => i.fields.duedate);
  const overdueOpen  = openWithDue.filter(i => new Date(i.fields.duedate) < NOW);
  const dueSoon      = openWithDue.filter(i => { const d = daysFromNow(i.fields.duedate); return d >= 0 && d <= 14; });
  const dueDateCoverage = pct(withDue.length, total);

  const closedOnTime  = closed.filter(i =>
    i.fields.duedate && i.fields.resolutiondate &&
    new Date(i.fields.resolutiondate) <= new Date(i.fields.duedate)
  );
  const closedWithDue = closed.filter(i => i.fields.duedate && i.fields.resolutiondate);
  const onTimeRate    = closedWithDue.length ? pct(closedOnTime.length, closedWithDue.length) : "—";

  const openWithDueDates = open.filter(i => i.fields.duedate);
  const overdueCount  = openWithDueDates.filter(i => daysFromNow(i.fields.duedate) < 0).length;
  const dueWithin7d   = openWithDueDates.filter(i => { const d = daysFromNow(i.fields.duedate); return d !== null && d >= 0 && d <= 7; }).length;
  const dueWithin30d  = openWithDueDates.filter(i => { const d = daysFromNow(i.fields.duedate); return d !== null && d > 7 && d <= 30; }).length;
  const dueLater      = openWithDueDates.filter(i => { const d = daysFromNow(i.fields.duedate); return d !== null && d > 30; }).length;

  const deadlineIssues = openWithDueDates
    .map(i => {
      const d = daysFromNow(i.fields.duedate);
      let label = "";
      if (d < -30)  label = `OVERDUE >${Math.abs(d)}d`;
      else if (d < 0)   label = `OVERDUE ${Math.abs(d)}d`;
      else if (d === 0) label = "DUE TODAY";
      else              label = `${d}d`;
      return {
        key:          i.key,
        summary:      i.fields.summary,
        status:       i.fields.status.name,
        assignee:     i.fields.assignee?.displayName ?? "unassigned",
        dueDate:      i.fields.duedate,
        daysUntilDue: d,
        label,
      };
    })
    .sort((a, b) => (a.daysUntilDue ?? Infinity) - (b.daysUntilDue ?? Infinity));

  const unassignedOpen = open.filter(i => !i.fields.assignee).length;
  const assignees = {}, reporters = {}, assigneeWorkload = {};
  for (const i of issues) {
    if (i.fields.reporter) reporters[i.fields.reporter.displayName] = (reporters[i.fields.reporter.displayName] || 0) + 1;
    if (i.fields.assignee) {
      const n = i.fields.assignee.displayName;
      assignees[n] = (assignees[n] || 0) + 1;
      if (isOpen(i)) assigneeWorkload[n] = (assigneeWorkload[n] || 0) + 1;
    }
  }
  const topAssignees     = top(assignees);
  const topReporters     = top(reporters);
  const topWorkload      = top(assigneeWorkload);
  const uniqueAssignees  = Object.keys(assignees).length;
  const uniqueReporters  = Object.keys(reporters).length;
  const topAssigneeShare = topAssignees[0] ? pct(topAssignees[0][1], total) : "—";

  const byType = {};
  for (const i of issues) {
    const t = i.fields.issuetype.name;
    byType[t] = (byType[t] || 0) + 1;
  }

  const byPriority = {};
  for (const i of issues) {
    const p = i.fields.priority?.name ?? "None";
    byPriority[p] = (byPriority[p] || 0) + 1;
  }
  const mediumPct = byPriority["Medium"] ? Math.round((byPriority["Medium"] / total) * 100) : 0;

  const labelMap = {};
  let withLabel = 0;
  for (const i of issues) {
    if (i.fields.labels?.length) {
      withLabel++;
      for (const l of i.fields.labels) labelMap[l] = (labelMap[l] || 0) + 1;
    }
  }
  const topLabels     = top(labelMap, 10);
  const labelCoverage = pct(withLabel, total);
  const uniqueLabels  = Object.keys(labelMap).length;

  const compMap = {};
  let withComp = 0;
  for (const i of issues) {
    if (i.fields.components?.length) {
      withComp++;
      for (const c of i.fields.components) compMap[c.name] = (compMap[c.name] || 0) + 1;
    }
  }
  const topComponents      = top(compMap, 10);
  const componentCoverage  = pct(withComp, total);

  const versionMap = {};
  let withFixVersion = 0;
  for (const i of issues) {
    if (i.fields.fixVersions?.length) {
      withFixVersion++;
      for (const v of i.fields.fixVersions) versionMap[v.name] = (versionMap[v.name] || 0) + 1;
    }
  }
  const topFixVersions     = top(versionMap, 5);
  const fixVersionCoverage = pct(withFixVersion, total);
  const releasedVersions   = versions.filter(v => v.released).length;
  const unreleasedVersions = versions.filter(v => !v.released && !v.archived).length;

  let withEstimate = 0, withTimeLogged = 0;
  let totalEstimatedSecs = 0, totalLoggedSecs = 0;
  const accuracyRatios = [];
  for (const i of issues) {
    const est   = i.fields.timeoriginalestimate || 0;
    const spent = i.fields.timespent || 0;
    if (est   > 0) { withEstimate++;   totalEstimatedSecs += est; }
    if (spent > 0) { withTimeLogged++; totalLoggedSecs    += spent; }
    if (est > 0 && spent > 0 && isDone(i)) accuracyRatios.push(spent / est);
  }
  const estimateCoverage = pct(withEstimate, total);
  const loggingCoverage  = pct(withTimeLogged, total);
  const totalEstimated   = hours(totalEstimatedSecs);
  const totalLogged      = hours(totalLoggedSecs);
  const avgAccuracy = accuracyRatios.length
    ? (accuracyRatios.reduce((s, r) => s + r, 0) / accuracyRatios.length * 100).toFixed(0) + "% of estimate"
    : "—";

  const withDesc    = issues.filter(i => hasDescription(i.fields)).length;
  const descCoverage = pct(withDesc, total);
  const openNoDesc  = open.filter(i => !hasDescription(i.fields)).length;

  const commentCounts    = issues.map(i => i.fields.comment?.total ?? 0);
  const totalComments    = commentCounts.reduce((s, c) => s + c, 0);
  const avgComments      = total ? (totalComments / total).toFixed(1) : "0";
  const zeroCommentIssues = commentCounts.filter(c => c === 0).length;
  const zeroCommentRate  = pct(zeroCommentIssues, total);
  const maxComments      = Math.max(...commentCounts, 0);

  const withAttachment     = issues.filter(i => (i.fields.attachment?.length ?? 0) > 0).length;
  const totalAttachments   = issues.reduce((s, i) => s + (i.fields.attachment?.length ?? 0), 0);
  const attachmentCoverage = pct(withAttachment, total);

  const withWorklog     = issues.filter(i => (i.fields.worklog?.total ?? 0) > 0).length;
  const worklogCoverage = pct(withWorklog, total);

  const watchCounts  = issues.map(i => i.fields.watches?.watchCount ?? 0);
  const totalWatchers = watchCounts.reduce((s, c) => s + c, 0);
  const avgWatchers  = total ? (totalWatchers / total).toFixed(1) : "0";
  const maxWatchers  = Math.max(...watchCounts, 0);

  const voteCounts = issues.map(i => i.fields.votes?.votes ?? 0);
  const totalVotes = voteCounts.reduce((s, c) => s + c, 0);
  const maxVotes   = Math.max(...voteCounts, 0);

  const withSubtasks  = issues.filter(i => (i.fields.subtasks?.length ?? 0) > 0).length;
  const totalSubtasks = issues.reduce((s, i) => s + (i.fields.subtasks?.length ?? 0), 0);
  const childIssues   = issues.filter(i => i.fields.parent).length;

  const withEnv = issues.filter(i => i.fields.environment?.content?.length > 0).length;

  const closureByType = {};
  for (const [type, count] of Object.entries(byType)) {
    const closedOfType = closed.filter(i => i.fields.issuetype.name === type).length;
    closureByType[type] = { total: count, closed: closedOfType, rate: pct(closedOfType, count) };
  }

  const openAges = open.map(i => daysAgo(i.fields.created));
  const ageDistribution = {
    under7:    openAges.filter(a => a < 7).length,
    "7to30":   openAges.filter(a => a >= 7 && a < 30).length,
    "30to90":  openAges.filter(a => a >= 30 && a < 90).length,
    "90to365": openAges.filter(a => a >= 90 && a < 365).length,
    over365:   openAges.filter(a => a >= 365).length,
  };
  const avgOpenAge = openAges.length
    ? Math.round(openAges.reduce((s, a) => s + a, 0) / openAges.length) : 0;

  const reopened  = open.filter(i => i.fields.resolutiondate).length;
  const boardTypes = (projectBoards ?? []).map(b => b.type);

  const linkTypeMap = {};
  let issuesWithLinks = 0, blockedByCount = 0, blocksOthersCount = 0;
  let duplicateLinks = 0, crossProjectLinkCount = 0;
  for (const i of issues) {
    const links = i.fields.issuelinks ?? [];
    if (links.length) issuesWithLinks++;
    for (const link of links) {
      const typeName   = link.type?.name ?? "Unknown";
      linkTypeMap[typeName] = (linkTypeMap[typeName] || 0) + 1;

      const lowerType   = typeName.toLowerCase();
      const lowerInward = (link.type?.inward ?? "").toLowerCase();
      if (lowerType.includes("block") || lowerInward.includes("block")) {
        if (link.inwardIssue)  blockedByCount++;
        if (link.outwardIssue) blocksOthersCount++;
      }
      if (lowerType.includes("duplic")) duplicateLinks++;

      const linkedKey = (link.inwardIssue ?? link.outwardIssue)?.key ?? "";
      if (linkedKey && !linkedKey.startsWith(key + "-")) crossProjectLinkCount++;
    }
  }
  const totalLinks    = Object.values(linkTypeMap).reduce((s, v) => s + v, 0);
  const topLinkTypes  = top(linkTypeMap);
  const linkCoverage  = pct(issuesWithLinks, total);

  const epicMap = {};
  let withEpicLink = 0;
  for (const i of issues) {
    const epicKey  = i.fields["customfield_10014"];
    const epicName = i.fields["customfield_10011"];
    const label    = epicKey ?? epicName;
    if (label) {
      withEpicLink++;
      epicMap[label] = (epicMap[label] || 0) + 1;
    }
  }
  const epicCoverage = pct(withEpicLink, total);
  const uniqueEpics  = Object.keys(epicMap).length;
  const topEpics     = top(epicMap, 5);

  let withSprint = 0, inActiveSprint = 0, inFutureSprint = 0, carriedOver = 0;
  const sprintMap = {};
  for (const i of issues) {
    const sprints = parseSprints(i.fields["customfield_10020"]);
    if (!sprints.length) continue;
    withSprint++;
    const latest      = sprints[sprints.length - 1];
    const latestState = (latest.state ?? "").toLowerCase();
    if (latestState === "active") inActiveSprint++;
    if (latestState === "future") inFutureSprint++;
    if (latest.name) sprintMap[latest.name] = (sprintMap[latest.name] || 0) + 1;
    if (sprints.some(s => (s.state ?? "").toLowerCase() === "closed") && isOpen(i)) carriedOver++;
  }
  const sprintCoverage = pct(withSprint, total);
  const topSprints     = top(sprintMap, 5);
  const sprintsInUse   = Object.keys(sprintMap).length;

  const cycleTimes = [];
  let actualReopens = 0, totalStatusTransitions = 0;
  const statusDestMap = {}, timeToFirstActionDays = [];

  for (const i of issues) {
    const histories = (i.changelog?.histories ?? [])
      .slice()
      .sort((a, b) => new Date(a.created) - new Date(b.created));

    const statusChanges = histories.filter(h => h.items.some(item => item.field === "status"));
    totalStatusTransitions += statusChanges.length;

    let wasInDone = false, lastActiveStart = null, firstDoneTime = null, firstTransitionDate = null;

    for (const h of statusChanges) {
      for (const item of h.items) {
        if (item.field !== "status") continue;

        const toName   = (item.toString ?? "").toLowerCase();
        const ts       = new Date(h.created);
        const dest     = item.toString ?? "Unknown";

        statusDestMap[dest] = (statusDestMap[dest] || 0) + 1;

        if (!firstTransitionDate) {
          firstTransitionDate = ts;
          timeToFirstActionDays.push(daysBetween(i.fields.created, ts));
        }

        if (DONE_STATUS_NAMES.has(toName)) {
          if (!wasInDone && lastActiveStart && !firstDoneTime) {
            firstDoneTime = ts;
            const ct = Math.round((ts - lastActiveStart) / 864e5);
            if (ct >= 0) cycleTimes.push(ct);
          }
          wasInDone = true;
        } else {
          if (wasInDone) { actualReopens++; firstDoneTime = null; }
          wasInDone        = false;
          lastActiveStart  = ts;
        }
      }
    }
  }

  const sortedCycle    = [...cycleTimes].sort((a, b) => a - b);
  const avgCycleTime   = sortedCycle.length ? Math.round(sortedCycle.reduce((s, v) => s + v, 0) / sortedCycle.length) : null;
  const medianCycleTime = sortedCycle.length ? sortedCycle[Math.floor(sortedCycle.length / 2)] : null;
  const p90CycleTime   = sortedCycle.length ? sortedCycle[Math.floor(sortedCycle.length * 0.9)] : null;

  const avgStatusTransitions  = total ? (totalStatusTransitions / total).toFixed(1) : "0";
  const avgTimeToFirstAction  = timeToFirstActionDays.length
    ? Math.round(timeToFirstActionDays.reduce((s, v) => s + v, 0) / timeToFirstActionDays.length) : null;
  const topStatusDestinations = top(statusDestMap, 6);

  return {
    key, name, total, isEmpty: false,
    open: open.length, closed: closed.length,
    closureRate: pct(closed.length, total),
    lastUpdated: lastUpdated.toISOString().split("T")[0],
    isDead, projectAgeDays,
    oldestIssue: oldestIssue.toISOString().split("T")[0],
    newestIssue: newestIssue.toISOString().split("T")[0],
    createdLast30, createdLast90,
    resolvedLast30, resolvedLast90,
    avgResolvedPerMonth,
    staleOpen, staleRate,
    avgResolutionDays, medianResolutionDays, p90ResolutionDays,
    withDue: withDue.length, dueDateCoverage,
    overdueOpen: overdueOpen.length, dueSoon: dueSoon.length,
    onTimeRate,
    openWithDueDate: openWithDueDates.length,
    overdueCount, dueWithin7d, dueWithin30d, dueLater,
    deadlineIssues,
    unassignedOpen, topAssignees, topReporters, topWorkload,
    uniqueAssignees, uniqueReporters, topAssigneeShare,
    byType, closureByType,
    byPriority, mediumPct,
    labelCoverage, uniqueLabels, topLabels, withLabel,
    componentCoverage, topComponents,
    fixVersionCoverage, topFixVersions,
    releasedVersions, unreleasedVersions,
    totalVersions: versions.length,
    totalComponents: components.length,
    estimateCoverage, loggingCoverage,
    totalEstimated, totalLogged, avgAccuracy,
    descCoverage, openNoDesc,
    avgComments, zeroCommentRate, maxComments, totalComments,
    attachmentCoverage, totalAttachments,
    worklogCoverage,
    avgWatchers, maxWatchers, totalWatchers,
    totalVotes, maxVotes,
    withSubtasks, totalSubtasks, childIssues,
    withEnv, reopened,
    ageDistribution, avgOpenAge,
    boardTypes,
    linkCoverage, totalLinks, issuesWithLinks,
    blockedByCount, blocksOthersCount, duplicateLinks, crossProjectLinkCount,
    topLinkTypes,
    epicCoverage, uniqueEpics, topEpics,
    sprintCoverage, sprintsInUse, inActiveSprint, inFutureSprint,
    carriedOver, topSprints,
    avgCycleTime, medianCycleTime, p90CycleTime,
    actualReopens, avgStatusTransitions, avgTimeToFirstAction,
    topStatusDestinations,
    boards: (projectBoards ?? []).map(b => ({ id: b.id, name: b.name, type: b.type })),
  };
}
