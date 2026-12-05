'use strict';
// Text and JSON output.
const { RULES, coverage, pctText } = require('./rules');

function counts(findings) {
  const c = { error: 0, warning: 0, info: 0 };
  for (const f of findings) c[f.severity] += 1;
  return c;
}

const findingLine = (f) => `${f.id} ${f.severity.padEnd(7)}  ${f.location}  ${f.message}`;

function checkText(findings, unanalyzed = []) {
  const lines = findings.map(findingLine);
  const c = counts(findings);
  lines.push(`findings: ${c.error} error, ${c.warning} warning, ${c.info} info`);
  if (unanalyzed.length) {
    const kinds = [...new Set(unanalyzed.map((t) => t || 'untyped'))].sort().join(', ');
    lines.push(`routines not analyzed: ${unanalyzed.length} (${kinds})`);
  }
  return lines.join('\n');
}

// Marker for a float that Python prints with a trailing ".0".
class Float {
  constructor(text) { this.text = text; }
}

// JSON as Python json.dumps(indent=2) writes it: ASCII only, floats keep ".0".
function dumps(value) {
  const json = JSON.stringify(value, (k, v) => (v instanceof Float ? `@@FLOAT:${v.text}@@` : v), 2);
  return json
    .replace(/"@@FLOAT:(.*?)@@"/g, '$1')
    .replace(/[^\x00-\x7f]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

function checkJson(path, findings) {
  return dumps({
    file: path,
    findings: findings.map((f) => ({ id: f.id, severity: f.severity, location: f.location, message: f.message })),
    counts: counts(findings),
  });
}

function statsRows(project) {
  return project.programs.flatMap((p) => p.routines.map((r) => {
    const { count, commented, pct } = coverage(r);
    return { location: `${p.name}/${r.name}`, type: r.type, count, commented, pct };
  }));
}

function statsText(project) {
  const table = [['routine', 'type', 'count', 'commented', 'coverage']];
  for (const r of statsRows(project)) {
    table.push([r.location, r.type, String(r.count), String(r.commented), r.pct === null ? 'n/a' : `${pctText(r.pct)}%`]);
  }
  const widths = [0, 1, 2, 3, 4].map((i) => Math.max(...table.map((row) => [...row[i]].length)));
  return table
    .map((row) => row.map((cell, i) => cell + ' '.repeat(widths[i] - [...cell].length)).join('  ').trimEnd())
    .join('\n');
}

function statsJson(path, project) {
  const routines = statsRows(project).map((r) => ({
    location: r.location,
    type: r.type,
    count: r.count,
    commented: r.commented,
    coverage: r.pct === null ? null : new Float(pctText(r.pct)),
  }));
  return dumps({ file: path, routines });
}

const rulesText = () => RULES.map(([id, sev, text]) => `${id} ${sev.padEnd(7)}  ${text}`).join('\n');

module.exports = { checkText, checkJson, statsText, statsJson, rulesText, counts, findingLine };
