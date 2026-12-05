'use strict';
// Small builders for inline test projects.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../src/cli');
const reader = require('../src/reader');
const rules = require('../src/rules');
const naming = require('../src/naming');

const ROOT = path.join(__dirname, '..');

const tag = (name, attrs = '', body = '') => `<Tag Name="${name}" TagType="Base" DataType="DINT" ${attrs}>${body}</Tag>`;
const desc = (t) => `<Description><![CDATA[${t}]]></Description>`;
const rung = (n, text, comment = 'c') => `<Rung Number="${n}">${comment ? `<Comment>${comment}</Comment>` : ''}<Text><![CDATA[${text}]]></Text></Rung>`;
const rll = (name, rungs, d = 'routine') => `<Routine Name="${name}" Type="RLL">${d ? desc(d) : ''}<RLLContent>${rungs.join('')}</RLLContent></Routine>`;
const st = (name, lines, d = 'routine') => `<Routine Name="${name}" Type="ST">${d ? desc(d) : ''}<STContent>${lines.map((l, i) => `<Line Number="${i}"><![CDATA[${l}]]></Line>`).join('')}</STContent></Routine>`;
const program = (name, tags, routines, d = 'program') => `<Program Name="${name}">${d ? desc(d) : ''}<Tags>${tags.join('')}</Tags><Routines>${routines.join('')}</Routines></Program>`;

function projectXml({ tags = [], programs = [], dataTypes = [], aois = [] } = {}) {
  return '<?xml version="1.0"?><RSLogix5000Content TargetType="Controller"><Controller Name="T">'
    + `<DataTypes>${dataTypes.map((n) => `<DataType Name="${n}"/>`).join('')}</DataTypes>`
    + `<AddOnInstructionDefinitions>${aois.map((n) => `<AddOnInstructionDefinition Name="${n}"/>`).join('')}</AddOnInstructionDefinitions>`
    + `<Tags>${tags.join('')}</Tags><Programs>${programs.join('')}</Programs></Controller></RSLogix5000Content>`;
}

// Lint inline XML. Returns the findings.
function lint(opts = {}, { enable = [], cfg } = {}) {
  const project = reader.parse(Buffer.from(projectXml(opts), 'utf8'));
  return rules.check(project, cfg || naming.load(), enable);
}

// Pairs "ID location" for one rule, or for all rules.
const hits = (findings, id) => findings.filter((f) => !id || f.id === id).map((f) => `${f.id} ${f.location}`);

// A commented RLL routine that uses every name given.
const usesAll = (...names) => rll('Main', [rung(0, `${names.map((n) => `XIC(${n})`).join('')}NOP();`)]);

function runCli(argv) {
  let out = '';
  let err = '';
  const code = main(argv, { out: (s) => { out += `${s}\n`; }, err: (s) => { err += `${s}\n`; } });
  return { code, out, err };
}

function tmpFile(name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l5x-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

module.exports = { ROOT, tag, desc, rung, rll, st, program, projectXml, lint, hits, usesAll, runCli, tmpFile };
