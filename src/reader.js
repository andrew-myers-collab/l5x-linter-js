'use strict';
// Read an L5X controller export into plain objects. Refuse DTDs and entities.
const fs = require('node:fs');
const xml = require('./xml');

const CONTROLLER = 'controller'; // scope value for controller-scope tags
const MAX_BYTES = 50 * 1024 * 1024;
const ALARM_TYPES = { ALARM_DIGITAL: 'digital', ALARM_ANALOG: 'analog' };
const ANALOG_LIMITS = ['HH', 'H', 'L', 'LL'];
const ERRNO_TEXT = { ENOENT: 'No such file or directory', EACCES: 'Permission denied', EPERM: 'Permission denied', EISDIR: 'Is a directory' };

class L5XError extends Error {}

function read(path) {
  let data;
  try {
    if (fs.statSync(path).size > MAX_BYTES) throw new L5XError('file is over 50 MB');
    data = fs.readFileSync(path);
  } catch (e) {
    if (e instanceof L5XError) throw e;
    throw new L5XError(`cannot read file: ${ERRNO_TEXT[e.code] || e.message}`);
  }
  return parse(data);
}

function decode(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString('utf16le');
  if (data[0] === 0xfe && data[1] === 0xff) return Buffer.from(data.subarray(2)).swap16().toString('utf16le');
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(data);
  } catch {
    throw new L5XError('bad XML: file is not valid UTF-8');
  }
}

function parse(data) {
  // Remove NUL bytes so the check also finds the markers in UTF-16 or UTF-32 text.
  const scan = Buffer.from(data.filter((b) => b !== 0)).toString('latin1').toUpperCase();
  if (scan.includes('<!DOCTYPE') || scan.includes('<!ENTITY')) {
    throw new L5XError('DTD or entity declaration found; refused');
  }
  let root;
  try {
    root = xml.parse(decode(data).replace(/^﻿/, ''));
  } catch (e) {
    if (e instanceof xml.XmlError) throw new L5XError(`bad XML: ${e.message}`);
    throw e;
  }
  if (root.tag !== 'RSLogix5000Content') {
    throw new L5XError(`root element is ${root.tag}, not RSLogix5000Content`);
  }
  if (root.attrs.TargetType !== 'Controller') {
    throw new L5XError('TargetType is not Controller; partial exports are out of scope');
  }
  const ctl = xml.find(root, 'Controller');
  if (!ctl) throw new L5XError('no Controller element');
  const names = (path) => xml.findAll(ctl, path).map((e) => e.attrs.Name ?? '');
  return {
    controller: ctl.attrs.Name ?? '',
    dataTypes: names('DataTypes/DataType'),
    aois: names('AddOnInstructionDefinitions/AddOnInstructionDefinition'),
    tags: readTags(ctl, CONTROLLER),
    programs: xml.findAll(ctl, 'Programs/Program').map(readProgram),
  };
}

// Stripped text of the first child at path, or an empty string.
function textOf(el, path) {
  const child = xml.find(el, path);
  return child ? child.text.trim() : '';
}

// Python int() accepts surrounding blanks and a sign; keep that behavior.
function toInt(value, fallback) {
  return typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value) ? parseInt(value, 10) : fallback;
}

function readTags(parent, scope) {
  return xml.findAll(parent, 'Tags/Tag').map((t) => {
    const a = t.attrs;
    const tag = {
      name: a.Name ?? '',
      scope,
      tagType: a.TagType ?? 'Base',
      dataType: a.DataType ?? '',
      aliasFor: a.AliasFor ?? '',
      externalAccess: a.ExternalAccess ?? '',
      description: textOf(t, 'Description'),
      alarm: null,
    };
    if (Object.hasOwn(ALARM_TYPES, tag.dataType)) tag.alarm = readAlarm(t, ALARM_TYPES[tag.dataType]);
    return tag;
  });
}

function readAlarm(t, kind) {
  const alarm = { kind, messages: {}, enabledLimits: new Set() };
  for (const data of t.children.filter((c) => c.tag === 'Data' && c.attrs.Format === 'Alarm')) {
    const params = xml.iter(data).slice(1).find((e) => e.tag === 'AlarmAnalogParameters');
    if (params) {
      alarm.enabledLimits = new Set(ANALOG_LIMITS.filter((k) => (params.attrs[`${k}Enabled`] ?? 'false').toLowerCase() === 'true'));
    }
    for (const msg of xml.iter(data).filter((e) => e.tag === 'Message')) {
      alarm.messages[msg.attrs.Type ?? ''] = textOf(msg, 'Text');
    }
  }
  return alarm;
}

function readProgram(p) {
  const name = p.attrs.Name ?? '';
  return {
    name,
    description: textOf(p, 'Description'),
    routines: xml.findAll(p, 'Routines/Routine').map(readRoutine),
    tags: readTags(p, name),
  };
}

function readRoutine(r) {
  const rt = {
    name: r.attrs.Name ?? '',
    type: r.attrs.Type ?? '',
    description: textOf(r, 'Description'),
    rungs: [],
    lines: [],
    operands: [],
  };
  if (rt.type === 'RLL') {
    rt.rungs = xml.findAll(r, 'RLLContent/Rung').map((n, i) => ({
      number: toInt(n.attrs.Number, i), comment: textOf(n, 'Comment'), text: textOf(n, 'Text'),
    }));
  } else if (rt.type === 'ST') {
    rt.lines = xml.findAll(r, 'STContent/Line').map((n, i) => ({ number: toInt(n.attrs.Number, i), text: n.text }));
  } else if (rt.type === 'FBD') {
    rt.operands = xml.findAll(r, 'FBDContent')
      .flatMap((c) => xml.iter(c))
      .filter((e) => e.attrs.Operand !== undefined)
      .map((e) => e.attrs.Operand);
  }
  return rt;
}

module.exports = { read, parse, L5XError, CONTROLLER };
