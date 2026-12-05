'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const h = require('./helpers');
const xml = require('../src/xml');
const rules = require('../src/rules');
const report = require('../src/report');

const sample = (n) => path.join(h.ROOT, 'samples', n);

test('check on the clean sample gives exit 0', () => {
  const r = h.runCli(['check', sample('clean.L5X')]);
  assert.equal(r.code, 0);
  assert.equal(r.out.trim(), 'findings: 0 error, 0 warning, 0 info');
});

test('check on the demo sample gives exit 1 and 6 error, 12 warning, 2 info', () => {
  const r = h.runCli(['check', sample('demo_line.L5X'), '--rules', sample('rules.json')]);
  assert.equal(r.code, 1);
  assert.match(r.out, /findings: 6 error, 12 warning, 2 info\nroutines not analyzed: 1 \(SFC\)\n$/);
});

test('info findings alone give exit 0', () => {
  const r = h.runCli(['check', sample('demo_line.L5X'), '--min-severity', 'info', '--enable', 'L5X034']);
  assert.equal(r.code, 1);
  const only = h.tmpFile('info.L5X', h.projectXml({ tags: [h.tag('Rw', 'ExternalAccess="Read/Write"')] }));
  assert.equal(h.runCli(['check', only]).code, 0);
});

test('missing file gives L5X090 and exit 2 in text and JSON', () => {
  const r = h.runCli(['check', 'no_such_file.L5X']);
  assert.equal(r.code, 2);
  assert.match(r.out, /^L5X090 error {4}no_such_file\.L5X  cannot read file: No such file or directory/);
  const j = h.runCli(['stats', 'no_such_file.L5X', '--format', 'json']);
  assert.equal(j.code, 2);
  assert.equal(JSON.parse(j.out).findings[0].id, 'L5X090');
});

test('empty file gives exit 2', () => {
  assert.equal(h.runCli(['check', h.tmpFile('empty.L5X', '')]).code, 2);
});

test('bad XML, wrong root, wrong TargetType and missing Controller give exit 2', () => {
  const bad = ['<a><b></a>', '<Other/>', '<RSLogix5000Content TargetType="Program"/>', '<RSLogix5000Content TargetType="Controller"/>', 'not xml'];
  for (const content of bad) {
    const r = h.runCli(['check', h.tmpFile('x.L5X', content)]);
    assert.equal(r.code, 2, content);
    assert.match(r.out, /^L5X090 error/);
  }
});

test('DTD is refused, also in UTF-16 text', () => {
  const doc = '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY e "x">]><a/>';
  assert.equal(h.runCli(['check', h.tmpFile('d8.L5X', doc)]).code, 2);
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(doc, 'utf16le')]);
  const r = h.runCli(['check', h.tmpFile('d16.L5X', u16)]);
  assert.equal(r.code, 2);
  assert.match(r.out, /DTD or entity declaration found; refused/);
});

test('wrong option, wrong choice, missing file argument and no command give exit 2', () => {
  assert.equal(h.runCli(['check', sample('clean.L5X'), '--bogus']).code, 2);
  assert.equal(h.runCli(['check', sample('clean.L5X'), '--format', 'xml']).code, 2);
  assert.equal(h.runCli(['check', sample('clean.L5X'), '--min-severity']).code, 2);
  assert.equal(h.runCli(['check']).code, 2);
  assert.equal(h.runCli([]).code, 2);
  assert.equal(h.runCli(['frobnicate']).code, 2);
});

test('unknown --enable rule ID gives exit 2', () => {
  const r = h.runCli(['check', sample('clean.L5X'), '--enable', 'L5X999']);
  assert.equal(r.code, 2);
  assert.match(r.err, /unknown rule ID L5X999/);
});

test('bad rules files give exit 2', () => {
  const cases = ['not json', '[]', '{"tag": "("}', '{"tag": 5}', '{"max_length": "40"}', '{"max_length": 4.5}', '{"min_rung_comment_pct": true}'];
  for (const c of cases) {
    assert.equal(h.runCli(['check', sample('clean.L5X'), '--rules', h.tmpFile('r.json', c)]).code, 2, c);
  }
  assert.equal(h.runCli(['check', sample('clean.L5X'), '--rules', 'missing_rules.json']).code, 2);
});

test('rules file keys override defaults and unknown keys are ignored', () => {
  const f = h.tmpFile('r.json', '{"max_length": 3, "other": 1}');
  const r = h.runCli(['check', h.tmpFile('t.L5X', h.projectXml({ tags: [h.tag('Abcd', 'ExternalAccess="Read/Write"')] })), '--rules', f]);
  assert.match(r.out, /L5X011 error {4}Abcd {2}name has 4 characters; limit is 3/);
});

test('--format=json style and option order are accepted', () => {
  const r = h.runCli(['check', '--format=json', '--min-severity=error', sample('demo_line.L5X')]);
  const data = JSON.parse(r.out);
  assert.equal(r.code, 1);
  assert.ok(data.findings.every((f) => f.severity === 'error'));
  assert.equal(data.counts.warning, 0);
});

test('rules command prints the 15 rules and exits 0', () => {
  const r = h.runCli(['rules']);
  assert.equal(r.code, 0);
  assert.equal(r.out.trim().split('\n').length, 15);
});

test('demo exits 0 and prints the summary lines', () => {
  const r = spawnSync(process.execPath, [path.join(h.ROOT, 'bin', 'cli.js'), 'demo'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /findings: 0 error, 0 warning, 0 info/);
  assert.match(r.stdout, /findings: 6 error, 12 warning, 2 info/);
  assert.match(r.stdout, /MainProgram\/Calc\s+ST\s+5\s+3\s+60\.0%/);
});

test('coverage rounding follows Python for an exact binary tie', () => {
  const lines = ['// c', ...Array.from({ length: 15 }, () => 'a := 1;')];
  const r = { type: 'ST', rungs: [], lines: lines.map((text, number) => ({ number, text })) };
  assert.equal(rules.coverage(r).pct, 6.2);
  assert.equal(report.counts([]).error, 0);
});

test('JSON output keeps the trailing .0 and escapes non-ASCII text', () => {
  const file = h.tmpFile('u.L5X', h.projectXml({ tags: [h.tag('Tempé', 'ExternalAccess="Read/Write"')], programs: [h.program('P', [], [h.usesAll('Tempé')])] }));
  const j = h.runCli(['check', file, '--format', 'json']).out;
  assert.match(j, /Temp\\u00e9/);
  const s = h.runCli(['stats', file, '--format', 'json']).out;
  assert.match(s, /"coverage": 100\.0\n/);
});

test('xml reader handles entities, CDATA, comments and single quotes', () => {
  const root = xml.parse("<a x='1 &amp; 2'><!-- c --><b>t&lt;<![CDATA[<raw>]]>&#65;&#x42;</b><?pi x?></a>");
  assert.equal(root.attrs.x, '1 & 2');
  assert.equal(root.children[0].text, 't<<raw>AB');
});

test('xml reader rejects broken input', () => {
  for (const bad of ['', '<a>', '<a></b>', '<a x=1/>', '<a>&bogus;</a>', '<a/><b/>', 'text<a/>', '<a x="1" x="2"/>']) {
    assert.throws(() => xml.parse(bad), xml.XmlError, bad);
  }
});
