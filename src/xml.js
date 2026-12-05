'use strict';
// Small XML reader for the L5X subset: elements, attributes, text, CDATA,
// comments, processing instructions, and the five standard entities.
// It has no DTD or custom entity support by design.

class XmlError extends Error {}

const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeRefs(s, where) {
  return s.replace(/&([^;&\s]*);?/g, (m, body) => {
    if (!m.endsWith(';')) throw new XmlError(`bad entity reference near ${where}`);
    if (body[0] === '#') {
      const hex = body[1] === 'x';
      const digits = body.slice(hex ? 2 : 1);
      if (!(hex ? /^[0-9A-Fa-f]+$/ : /^[0-9]+$/).test(digits)) throw new XmlError(`bad character reference near ${where}`);
      const cp = parseInt(digits, hex ? 16 : 10);
      if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw new XmlError(`bad character reference near ${where}`);
      return String.fromCodePoint(cp);
    }
    if (!(body in NAMED)) throw new XmlError(`undefined entity &${body}; near ${where}`);
    return NAMED[body];
  });
}

const NAME = /[^\s/>=<"'&!?]+/y;
const WS = /\s*/y;

function parse(input) {
  const src = input.replace(/\r\n?/g, '\n');
  let pos = 0;
  const fail = (msg) => { throw new XmlError(`${msg} at offset ${pos}`); };
  const skipWs = () => { WS.lastIndex = pos; WS.exec(src); pos = WS.lastIndex; };
  const startsWith = (s) => src.startsWith(s, pos);
  const skipPast = (end, what) => {
    const i = src.indexOf(end, pos);
    if (i < 0) fail(`unterminated ${what}`);
    pos = i + end.length;
  };

  // Skip comments, processing instructions, and white space.
  function misc() {
    for (;;) {
      skipWs();
      if (startsWith('<!--')) skipPast('-->', 'comment');
      else if (startsWith('<?')) skipPast('?>', 'processing instruction');
      else return;
    }
  }

  function readName() {
    NAME.lastIndex = pos;
    const m = NAME.exec(src);
    if (!m) fail('name expected');
    pos = NAME.lastIndex;
    return m[0];
  }

  function readAttrs() {
    const attrs = {};
    for (;;) {
      skipWs();
      const c = src[pos];
      if (c === '>' || c === '/' || c === undefined) return attrs;
      const name = readName();
      skipWs();
      if (src[pos] !== '=') fail('"=" expected after attribute name');
      pos++;
      skipWs();
      const q = src[pos];
      if (q !== '"' && q !== "'") fail('quoted attribute value expected');
      const end = src.indexOf(q, pos + 1);
      if (end < 0) fail('unterminated attribute value');
      const raw = src.slice(pos + 1, end);
      if (raw.includes('<')) fail('"<" in attribute value');
      if (Object.hasOwn(attrs, name)) fail(`duplicate attribute ${name}`);
      attrs[name] = decodeRefs(raw.replace(/[\t\n]/g, ' '), name);
      pos = end + 1;
    }
  }

  misc();
  if (startsWith('<!')) fail('DTD or declaration not allowed');
  if (src[pos] !== '<') fail('root element expected');

  let root = null;
  const stack = [];
  for (;;) {
    if (stack.length === 0 && root) break;
    const top = stack[stack.length - 1];
    if (src[pos] === undefined) fail('unclosed element');
    if (startsWith('<!--')) { skipPast('-->', 'comment'); continue; }
    if (startsWith('<?')) { skipPast('?>', 'processing instruction'); continue; }
    if (startsWith('<![CDATA[')) {
      if (!top) fail('CDATA outside the root element');
      const i = src.indexOf(']]>', pos);
      if (i < 0) fail('unterminated CDATA section');
      if (top.children.length === 0) top.text += src.slice(pos + 9, i);
      pos = i + 3;
      continue;
    }
    if (startsWith('</')) {
      pos += 2;
      const name = readName();
      skipWs();
      if (src[pos] !== '>') fail('">" expected');
      pos++;
      if (!top || top.tag !== name) fail(`mismatched end tag ${name}`);
      stack.pop();
      continue;
    }
    if (src[pos] === '<') {
      if (src[pos + 1] === '!') fail('declaration not allowed');
      pos++;
      const tag = readName();
      const attrs = readAttrs();
      const el = { tag, attrs, children: [], text: '' };
      if (top) top.children.push(el); else root = el;
      if (src[pos] === '/') {
        pos++;
        if (src[pos] !== '>') fail('">" expected');
        pos++;
      } else if (src[pos] === '>') {
        pos++;
        stack.push(el);
      } else fail('">" or "/>" expected');
      continue;
    }
    // Character data.
    let end = src.indexOf('<', pos);
    if (end < 0) end = src.length;
    const raw = src.slice(pos, end);
    if (raw.includes(']]>')) fail('"]]>" in text');
    const text = decodeRefs(raw, 'text');
    if (!top) fail('text outside the root element');
    if (top.children.length === 0) top.text += text;
    pos = end;
  }
  misc();
  if (pos < src.length) fail('content after the root element');
  return root;
}

// Path lookup in the style of a simple XPath: "A/B/C" uses direct children.
function findAll(el, path) {
  let level = [el];
  for (const step of path.split('/')) {
    level = level.flatMap((e) => e.children.filter((c) => c.tag === step));
  }
  return level;
}

const find = (el, path) => findAll(el, path)[0];

// Every element below el in document order, el included.
function iter(el) {
  const out = [el];
  for (const c of el.children) out.push(...iter(c));
  return out;
}

module.exports = { parse, findAll, find, iter, XmlError };
