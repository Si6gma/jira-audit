# jira-audit

Pulls a full snapshot of a Jira Cloud instance and generates offline reports.

## Setup

```bash
cp .env.example .env
# fill in your credentials
npm install   # nothing to install, Node 18+ only
```

## Usage

```bash
node main.js
```

```
Jira Audit Tool
---------------
  1. Pull fresh data from Jira
  2. Analyze existing data
```

Run **1** once to fetch everything from the API into `raw/jira-raw-data.json`.  
Run **2** as many times as you like — no API calls, just reads the snapshot.

Reports are written to `reports/YYYY-MM-DD/` and overwrite if run again on the same day.

## Output

| File | Description |
|------|-------------|
| `reports/YYYY-MM-DD/jira-audit-report.md` | Summary tables for all projects |
| `reports/YYYY-MM-DD/full-jira-audit.md` | Per-project deep-dive |
| `reports/YYYY-MM-DD/jira-audit-data.json` | Structured analysis data |

## Requirements

Node 18+ (uses native `fetch` and ES modules).
