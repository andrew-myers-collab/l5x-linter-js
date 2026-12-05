'use strict';
const fs = require('node:fs');

const DEFAULT_REGEX = '^[A-Z][A-Za-z0-9]*(_[A-Z0-9][A-Za-z0-9]*)*$';
const KINDS = ['tag', 'program', 'routine'];
const DEFAULTS = {
  tag: DEFAULT_REGEX,
  program: DEFAULT_REGEX,
  routine: DEFAULT_REGEX,
  max_length: 40,
  min_rung_comment_pct: 50,
};

class RulesError extends Error {}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

// Load the naming rules file; missing keys use the defaults.
function load(path) {
  const cfg = { ...DEFAULTS };
  if (path) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path, 'utf8'));
    } catch (e) {
      throw new RulesError(`cannot read rules file ${path}: ${e.message}`);
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      throw new RulesError('rules file must hold a JSON object');
    }
    for (const k of Object.keys(DEFAULTS)) if (Object.hasOwn(data, k)) cfg[k] = data[k];
  }
  cfg.patterns = {};
  for (const k of KINDS) {
    try {
      if (typeof cfg[k] !== 'string') throw new TypeError('regex must be a string');
      cfg.patterns[k] = new RegExp(`^(?:${cfg[k]})$`);
    } catch (e) {
      throw new RulesError(`bad naming regex: ${e.message}`);
    }
  }
  if (!Number.isInteger(cfg.max_length)) throw new RulesError('max_length must be an integer');
  if (!isNumber(cfg.min_rung_comment_pct)) throw new RulesError('min_rung_comment_pct must be a number');
  return cfg;
}

// Return [ruleId, message] pairs for one name.
function checkName(kind, name, cfg) {
  const out = [];
  if (!cfg.patterns[kind].test(name)) out.push(['L5X010', `name does not match the ${kind} naming rule`]);
  const len = [...name].length;
  if (len > cfg.max_length) out.push(['L5X011', `name has ${len} characters; limit is ${cfg.max_length}`]);
  return out;
}

// Return [index, firstName] for each name that differs only by case from an earlier one.
function caseDuplicates(names) {
  const seen = new Map();
  const out = [];
  names.forEach((name, i) => {
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
    else if (seen.get(key) !== name) out.push([i, seen.get(key)]);
  });
  return out;
}

module.exports = { load, checkName, caseDuplicates, RulesError, DEFAULTS };
