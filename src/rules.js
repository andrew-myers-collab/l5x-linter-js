'use strict';
// Lint rules. check() returns the sorted findings for one project.
const naming = require('./naming');
const { CONTROLLER } = require('./reader');
const refs = require('./refs');

const RULES = [
  ['L5X001', 'warning', 'tag is never referenced in logic and has no external access'],
  ['L5X002', 'info', 'tag is never referenced in logic but may be used outside it (HMI access, alarm, produced/consumed)'],
  ['L5X010', 'warning', 'name does not match the naming regex for its kind (tag, program, routine)'],
  ['L5X011', 'error', 'name is longer than max_length'],
  ['L5X012', 'error', 'two names in one scope differ only by case'],
  ['L5X020', 'error', 'alarm has no message text (digital DM, or an enabled analog limit)'],
  ['L5X030', 'warning', 'routine has no description'],
  ['L5X031', 'warning', 'RLL rung has no comment'],
  ['L5X032', 'warning', 'routine comment coverage is below min_rung_comment_pct'],
  ['L5X033', 'warning', 'program has no description'],
  ['L5X034', 'info', 'tag has no description (off by default; --enable L5X034)'],
  ['L5X040', 'error', 'alias target base tag does not exist in scope'],
  ['L5X041', 'error', 'operand in logic is not a declared tag, AOI name, or data type name'],
  ['L5X090', 'error', 'file is not readable as an L5X controller project'],
  ['L5X091', 'info', 'SFC or unknown routine type; its references are not read'],
];
const SEVERITY = Object.fromEntries(RULES.map(([id, sev]) => [id, sev]));
const ANALYZED = new Set(['RLL', 'ST', 'FBD']);
const ANALOG_LIMITS = ['HH', 'H', 'L', 'LL'];
const EXTERNAL = new Set(['Read/Write', 'Read Only']);

const finding = (id, location, message) => ({ id, severity: SEVERITY[id], location, message });

const tagLocation = (tag) => (tag.scope === CONTROLLER ? tag.name : `${tag.scope}/${tag.name}`);

// Python round() rounds an exact binary tie to the even digit; toFixed() rounds it up.
function round1(x) {
  const quarters = x * 4;
  if (Number.isInteger(quarters) && quarters % 2 !== 0) {
    const down = Math.floor(x * 10);
    return (down % 2 === 0 ? down : down + 1) / 10;
  }
  return Number(x.toFixed(1));
}

// Return { count, commented, pct }. pct is null when the count is 0.
function coverage(routine) {
  let count = 0;
  let commented = 0;
  if (routine.type === 'RLL') {
    count = routine.rungs.length;
    commented = routine.rungs.filter((r) => r.comment).length;
  } else if (routine.type === 'ST') {
    count = routine.lines.length;
    commented = routine.lines.filter((l) => refs.stLineCommented(l.text)).length;
  }
  return { count, commented, pct: count ? round1((commented * 100) / count) : null };
}

// Text of a coverage value as Python prints it: 25.0, 66.7.
const pctText = (pct) => (Number.isInteger(pct) ? pct.toFixed(1) : String(pct));

// Types of the routines whose logic is not read.
const unanalyzed = (project) => project.programs.flatMap((p) => p.routines).map((r) => r.type).filter((t) => !ANALYZED.has(t));

// Yield [location, operand names] for each rung, line, or FBD routine.
function logicRefs(prog, routine) {
  const loc = `${prog.name}/${routine.name}`;
  if (routine.type === 'RLL') {
    return routine.rungs.map((rung) => [`${loc} rung ${rung.number}`, refs.rllOperands(rung.text)]);
  }
  if (routine.type === 'ST') {
    // Strip comments over the whole routine so multi-line comments go too.
    const stripped = refs.stStrip(routine.lines.map((l) => l.text.replaceAll('\n', ' ')).join('\n')).split('\n');
    return routine.lines.map((l, i) => [`${loc} line ${l.number}`, refs.stOperands(stripped[i])]);
  }
  if (routine.type === 'FBD') return [[loc, routine.operands.flatMap(refs.fbdOperands)]];
  return [];
}

// Compare strings by code point, as Python does.
const cmpStr = (a, b) => {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i].codePointAt(0) - y[i].codePointAt(0);
  }
  return x.length - y.length;
};

// Natural order: digit runs compare as numbers, text compares in lower case.
function natural(location) {
  return location.split(/(\d+)/).map((p, i) => (i % 2 ? BigInt(p) : p.toLowerCase()));
}

function cmpNatural(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (typeof a[i] === 'bigint') {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    } else {
      const c = cmpStr(a[i], b[i]);
      if (c) return c;
    }
  }
  return a.length - b.length;
}

function sortFindings(list) {
  const keyed = list.map((f) => ({ f, nat: natural(f.location) }));
  keyed.sort((a, b) => cmpStr(a.f.id, b.f.id) || cmpNatural(a.nat, b.nat)
    || cmpStr(a.f.location, b.f.location) || cmpStr(a.f.message, b.f.message));
  return keyed.map((k) => k.f);
}

function check(project, cfg = naming.load(), enable = []) {
  const enabled = new Set(enable.map((e) => e.toUpperCase()));
  const out = [];
  const add = (id, loc, msg) => out.push(finding(id, loc, msg));

  // items: list of [name, location]
  const names = (kind, items) => {
    for (const [name, loc] of items) {
      for (const [id, msg] of naming.checkName(kind, name, cfg)) add(id, loc, msg);
    }
    for (const [i, first] of naming.caseDuplicates(items.map(([n]) => n))) {
      add('L5X012', items[i][1], `name differs only by case from '${first}'`);
    }
  };

  const allTags = [...project.tags, ...project.programs.flatMap((p) => p.tags)];
  names('tag', project.tags.map((t) => [t.name, tagLocation(t)]));
  names('program', project.programs.map((p) => [p.name, p.name]));
  for (const p of project.programs) {
    names('routine', p.routines.map((r) => [r.name, `${p.name}/${r.name}`]));
    names('tag', p.tags.map((t) => [t.name, tagLocation(t)]));
  }

  // References: mark used tags, report unknown operands.
  const known = new Set([...project.dataTypes, ...project.aois].map((n) => n.toLowerCase()));
  const used = new Set();
  const unknownSeen = new Set();
  for (const p of project.programs) {
    const scope = new refs.Scope(project.tags, p.tags);
    if (!p.description) add('L5X033', p.name, 'program has no description');
    for (const r of p.routines) {
      const loc = `${p.name}/${r.name}`;
      if (!r.description) add('L5X030', loc, 'routine has no description');
      if (!ANALYZED.has(r.type)) {
        add('L5X091', loc, `${r.type || 'untyped'} routine not analyzed; L5X001 results may be incomplete`);
        continue;
      }
      for (const [place, operands] of logicRefs(p, r)) {
        for (const op of operands) {
          const tags = scope.expand(op);
          tags.forEach((t) => used.add(t));
          const key = `${loc}\u0000${op.toLowerCase()}`;
          if (!tags.length && !known.has(op.toLowerCase()) && !unknownSeen.has(key)) {
            unknownSeen.add(key);
            add('L5X041', place, `operand '${op}' is not a declared tag`);
          }
        }
      }
      if (r.type === 'RLL') {
        for (const rung of r.rungs) {
          if (!rung.comment) add('L5X031', `${loc} rung ${rung.number}`, 'rung has no comment');
        }
      }
      const { pct } = coverage(r);
      if (pct !== null && pct < cfg.min_rung_comment_pct) {
        add('L5X032', loc, `comment coverage ${pctText(pct)}% is below ${cfg.min_rung_comment_pct}%`);
      }
    }
  }

  for (const t of allTags) {
    const loc = tagLocation(t);
    if (!used.has(t)) {
      if (EXTERNAL.has(t.externalAccess) || t.alarm || t.tagType === 'Produced' || t.tagType === 'Consumed') {
        add('L5X002', loc, 'tag is not referenced in logic (external use possible)');
      } else {
        add('L5X001', loc, 'tag is never referenced in logic');
      }
    }
    if (t.alarm) {
      if (t.alarm.kind === 'digital' && !t.alarm.messages.DM) {
        add('L5X020', loc, 'digital alarm has no DM message text');
      } else if (t.alarm.kind === 'analog') {
        for (const lim of ANALOG_LIMITS) {
          if (t.alarm.enabledLimits.has(lim) && !t.alarm.messages[lim]) {
            add('L5X020', `${loc}/${lim}`, `analog limit ${lim} is enabled but has no message text`);
          }
        }
      }
    }
    if (t.tagType === 'Alias') {
      const owner = project.programs.find((p) => p.name === t.scope);
      const scope = new refs.Scope(project.tags, owner ? owner.tags : []);
      const target = refs.baseName(t.aliasFor);
      if (!target || !scope.findAll(target, t.scope === CONTROLLER).length) {
        add('L5X040', loc, `alias target '${t.aliasFor}' does not exist in scope`);
      }
    }
    if (enabled.has('L5X034') && !t.description) add('L5X034', loc, 'tag has no description');
  }

  return sortFindings(out);
}

module.exports = { RULES, SEVERITY, check, coverage, unanalyzed, pctText, tagLocation };
