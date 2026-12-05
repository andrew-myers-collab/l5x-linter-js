'use strict';
// Operand extraction from logic text, and tag lookup by scope.
const { CONTROLLER } = require('./reader');

const MAX_ALIAS_DEPTH = 5;

// Order matters: radix literal, then number, then identifier (with optional
// leading dot for a member and optional "(" for an instruction or function).
const TOKEN = /\d+#[0-9A-Fa-f_]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|(\.?)([A-Za-z_][A-Za-z0-9_]*)(\s*\()?/g;
const ST_STRIP = /\(\*.*?\*\)|\/\*.*?\*\/|\/\/[^\n]*|'[^']*'|"[^"]*"/gs;
const ST_KEYWORDS = new Set(
  ('IF THEN ELSIF ELSE END_IF CASE OF END_CASE FOR TO BY DO END_FOR WHILE END_WHILE '
    + 'REPEAT UNTIL END_REPEAT RETURN EXIT AND OR XOR NOT MOD TRUE FALSE').split(' '),
);

// Unique identifiers in order of first use.
function scan(text, skip = new Set()) {
  const out = new Set();
  for (const [, dot, name, call] of text.matchAll(TOKEN)) {
    if (name === undefined || dot || call || skip.has(name.toUpperCase())) continue;
    out.add(name);
  }
  return [...out];
}

// Text before the first '.' or '['.
const baseName = (operand) => operand.split(/[.[]/, 1)[0].trim();

const rllOperands = (text) => scan(text);

// Replace ST comments and string literals with blanks; keep line breaks.
function stStrip(text) {
  return text.replace(ST_STRIP, (m) => '\n'.repeat(m.split('\n').length - 1) || ' ');
}

const stOperands = (text) => scan(stStrip(text), ST_KEYWORDS);

const stLineCommented = (text) => ['//', '(*', '*)', '/*', '*/'].some((mark) => text.includes(mark));

const fbdOperands = (operand) => scan(operand);

function indexTags(tags) {
  const index = new Map();
  for (const t of tags) {
    const key = t.name.toLowerCase();
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(t);
  }
  return index;
}

// Tag lookup for one program: program tags shadow controller tags.
class Scope {
  constructor(controllerTags, programTags = []) {
    this.ctl = indexTags(controllerTags);
    this.prog = indexTags(programTags);
  }

  findAll(name, controllerOnly = false) {
    const key = name.toLowerCase();
    if (!controllerOnly && this.prog.has(key)) return this.prog.get(key);
    return this.ctl.get(key) ?? [];
  }

  // Tags for name plus alias targets, up to MAX_ALIAS_DEPTH levels.
  expand(name) {
    const out = [];
    const todo = this.findAll(name).map((t) => [t, 0]);
    while (todo.length) {
      const [tag, depth] = todo.pop();
      if (out.includes(tag)) continue;
      out.push(tag);
      if (tag.tagType === 'Alias' && tag.aliasFor && depth < MAX_ALIAS_DEPTH) {
        const targets = this.findAll(baseName(tag.aliasFor), tag.scope === CONTROLLER);
        todo.push(...targets.map((t) => [t, depth + 1]));
      }
    }
    return out;
  }
}

module.exports = { Scope, baseName, rllOperands, stOperands, stStrip, stLineCommented, fbdOperands, ST_KEYWORDS };
