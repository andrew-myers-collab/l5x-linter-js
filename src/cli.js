'use strict';
// Command line: check, stats, rules, demo.
const path = require('node:path');
const naming = require('./naming');
const reader = require('./reader');
const report = require('./report');
const rules = require('./rules');

const SEV_ORDER = { info: 0, warning: 1, error: 2 };
const USAGE = `usage: l5x_linter {check,stats,rules,demo} ...
  check FILE [--rules RULES.json] [--format text|json] [--min-severity info|warning|error] [--enable RULE_ID]
  stats FILE [--format text|json]
  rules
  demo`;

class UsageError extends Error {}

// Parse the arguments of one command. spec: { options: {name: {choices, multi, default}} }.
function parseArgs(argv, options, wantsFile) {
  const out = { file: null };
  for (const [name, o] of Object.entries(options)) out[name] = o.multi ? [] : o.default;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const [flag, inline] = arg.split(/=(.*)/s, 2);
      const name = flag.slice(2);
      const o = options[name];
      if (!o) throw new UsageError(`unrecognized arguments: ${arg}`);
      const value = inline ?? argv[++i];
      if (value === undefined) throw new UsageError(`argument --${name}: expected one argument`);
      if (o.choices && !o.choices.includes(value)) {
        throw new UsageError(`argument --${name}: invalid choice: '${value}' (choose from ${o.choices.join(', ')})`);
      }
      if (o.multi) out[name].push(value); else out[name] = value;
    } else if (wantsFile && out.file === null) {
      out.file = arg;
    } else {
      throw new UsageError(`unrecognized arguments: ${arg}`);
    }
  }
  if (wantsFile && out.file === null) throw new UsageError('the following arguments are required: file');
  return out;
}

// Read the project, or print L5X090 and return null.
function load(file, fmt, io) {
  try {
    return reader.read(file);
  } catch (e) {
    if (!(e instanceof reader.L5XError)) throw e;
    const f = [{ id: 'L5X090', severity: rules.SEVERITY.L5X090, location: file, message: e.message }];
    io.out(fmt === 'json' ? report.checkJson(file, f) : report.checkText(f));
    return null;
  }
}

function cmdCheck(args, io) {
  for (const rid of args.enable) {
    if (!(rid.toUpperCase() in rules.SEVERITY)) {
      io.err(`error: unknown rule ID ${rid}`);
      return 2;
    }
  }
  let cfg;
  try {
    cfg = naming.load(args.rules);
  } catch (e) {
    if (!(e instanceof naming.RulesError)) throw e;
    io.err(`error: ${e.message}`);
    return 2;
  }
  const project = load(args.file, args.format, io);
  if (!project) return 2;
  const floor = SEV_ORDER[args['min-severity']];
  const findings = rules.check(project, cfg, args.enable).filter((f) => SEV_ORDER[f.severity] >= floor);
  io.out(args.format === 'json'
    ? report.checkJson(args.file, findings)
    : report.checkText(findings, rules.unanalyzed(project)));
  return findings.some((f) => f.severity === 'warning' || f.severity === 'error') ? 1 : 0;
}

function cmdStats(args, io) {
  const project = load(args.file, args.format, io);
  if (!project) return 2;
  io.out(args.format === 'json' ? report.statsJson(args.file, project) : report.statsText(project));
  return 0;
}

// Run the main commands on the sample files and print a short summary. Exit 0.
function cmdDemo(io) {
  const samples = path.join(__dirname, '..', 'samples');
  const clean = path.join(samples, 'clean.L5X');
  const line = path.join(samples, 'demo_line.L5X');
  const capture = (fn) => {
    const lines = [];
    const code = fn({ out: (s) => lines.push(s), err: (s) => lines.push(s) });
    return { code, lines: lines.join('\n').split('\n') };
  };
  const check = (file, extra) => capture((c) => cmdCheck({ file, format: 'text', 'min-severity': 'info', enable: [], ...extra }, c));

  const a = check(clean, { rules: undefined });
  io.out('check samples/clean.L5X');
  a.lines.forEach((l) => io.out(`  ${l}`));
  io.out(`  exit code ${a.code}`);

  const b = check(line, { rules: path.join(samples, 'rules.json') });
  io.out('check samples/demo_line.L5X --rules samples/rules.json');
  b.lines.filter((l) => /^(findings|routines not analyzed):/.test(l)).forEach((l) => io.out(`  ${l}`));
  io.out(`  exit code ${b.code}`);

  const s = capture((c) => cmdStats({ file: line, format: 'text' }, c));
  io.out('stats samples/demo_line.L5X');
  s.lines.forEach((l) => io.out(`  ${l}`));
  return 0;
}

// Run the CLI. io = { out(text), err(text) }. Returns the exit code.
function main(argv, io = { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) }) {
  const [command, ...rest] = argv;
  try {
    if (command === '-h' || command === '--help') { io.out(USAGE); return 0; }
    switch (command) {
      case 'check':
        return cmdCheck(parseArgs(rest, {
          rules: { default: undefined },
          format: { choices: ['text', 'json'], default: 'text' },
          'min-severity': { choices: Object.keys(SEV_ORDER), default: 'info' },
          enable: { multi: true },
        }, true), io);
      case 'stats':
        return cmdStats(parseArgs(rest, { format: { choices: ['text', 'json'], default: 'text' } }, true), io);
      case 'rules':
        parseArgs(rest, {}, false);
        io.out(report.rulesText());
        return 0;
      case 'demo':
        parseArgs(rest, {}, false);
        return cmdDemo(io);
      default:
        throw new UsageError(command === undefined
          ? 'the following arguments are required: command'
          : `argument command: invalid choice: '${command}' (choose from check, stats, rules, demo)`);
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    io.err(USAGE);
    io.err(`l5x_linter: error: ${e.message}`);
    return 2;
  }
}

module.exports = { main };
