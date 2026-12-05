'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const naming = require('../src/naming');
const h = require('./helpers');

const { tag, rll, rung, st, program, lint, hits, usesAll, desc } = h;

test('L5X001 fires for an unused tag with no external access', () => {
  const f = lint({ tags: [tag('Spare', 'ExternalAccess="None"'), tag('Used', 'ExternalAccess="None"')], programs: [program('P', [], [usesAll('Used')])] });
  assert.deepEqual(hits(f, 'L5X001'), ['L5X001 Spare']);
});

test('L5X001 does not fire for a tag used in logic, member and index forms', () => {
  const f = lint({ tags: [tag('Arr', 'ExternalAccess="None"'), tag('Idx', 'ExternalAccess="None"')], programs: [program('P', [], [rll('Main', [rung(0, 'XIC(Arr[Idx].Bit)NOP();')])])] });
  assert.deepEqual(hits(f, 'L5X001'), []);
});

test('L5X002 fires for external access, alarms, produced and consumed tags', () => {
  const alarm = '<Tag Name="Al" TagType="Base" DataType="ALARM_DIGITAL" ExternalAccess="None"><Data Format="Alarm"><AlarmConfig><Messages><Message Type="DM"><Text>x</Text></Message></Messages></AlarmConfig></Data></Tag>';
  const f = lint({ tags: [tag('Rw', 'ExternalAccess="Read/Write"'), tag('Ro', 'ExternalAccess="Read Only"'), alarm,
    '<Tag Name="Pr" TagType="Produced" DataType="DINT"/>', '<Tag Name="Co" TagType="Consumed" DataType="DINT"/>'] });
  assert.deepEqual(hits(f, 'L5X002'), ['L5X002 Al', 'L5X002 Co', 'L5X002 Pr', 'L5X002 Ro', 'L5X002 Rw']);
  assert.deepEqual(hits(f, 'L5X001'), []);
});

test('L5X010 fires for bad names and not for good names', () => {
  const f = lint({ tags: [tag('good_Name'), tag('Good_Name'), tag('Bad__Name'), tag('A_1')] });
  assert.deepEqual(hits(f, 'L5X010'), ['L5X010 Bad__Name', 'L5X010 good_Name']);
});

test('L5X010 covers program and routine names', () => {
  const f = lint({ programs: [program('bad', [], [rll('also_bad', [rung(0, 'NOP();')])])] });
  assert.deepEqual(hits(f, 'L5X010'), ['L5X010 bad', 'L5X010 bad/also_bad']);
});

test('L5X011 fires at 41 characters and not at 40', () => {
  const n40 = `A${'b'.repeat(39)}`;
  const f = lint({ tags: [tag(n40), tag(`${n40}c`)] });
  assert.deepEqual(hits(f, 'L5X011'), [`L5X011 ${n40}c`]);
  assert.match(f.find((x) => x.id === 'L5X011').message, /^name has 41 characters; limit is 40$/);
});

test('L5X012 fires for names that differ only by case', () => {
  const f = lint({ tags: [tag('Speed'), tag('SPEED'), tag('Other')] });
  assert.deepEqual(hits(f, 'L5X012'), ['L5X012 SPEED']);
  assert.equal(f.find((x) => x.id === 'L5X012').message, "name differs only by case from 'Speed'");
});

test('L5X012 does not fire for the same name in different scopes', () => {
  const f = lint({ tags: [tag('Speed')], programs: [program('P', [tag('SPEED')], [usesAll('Speed')])] });
  assert.deepEqual(hits(f, 'L5X012'), []);
});

const alarmTag = (type, params, msgs) => `<Tag Name="Al" TagType="Base" DataType="${type}" ExternalAccess="None"><Data Format="Alarm">${params}<AlarmConfig><Messages>${msgs}</Messages></AlarmConfig></Data></Tag>`;
const msg = (t, text) => `<Message Type="${t}"><Text>${text}</Text></Message>`;

test('L5X020 fires for a digital alarm with blank text', () => {
  const f = lint({ tags: [alarmTag('ALARM_DIGITAL', '', msg('DM', '   '))] });
  assert.deepEqual(hits(f, 'L5X020'), ['L5X020 Al']);
});

test('L5X020 does not fire for a digital alarm with text', () => {
  const f = lint({ tags: [alarmTag('ALARM_DIGITAL', '', msg('DM', 'Fault'))] });
  assert.deepEqual(hits(f, 'L5X020'), []);
});

test('L5X020 fires only for enabled analog limits without text', () => {
  const params = '<AlarmAnalogParameters HHEnabled="true" HEnabled="True" LEnabled="false" LLEnabled="true"/>';
  const f = lint({ tags: [alarmTag('ALARM_ANALOG', params, msg('HH', 'ok') + msg('H', '') + msg('L', ''))] });
  assert.deepEqual(hits(f, 'L5X020'), ['L5X020 Al/H', 'L5X020 Al/LL']);
});

test('L5X030 and L5X033 fire for a missing description', () => {
  const f = lint({ programs: [program('P', [], [rll('R', [rung(0, 'NOP();')], '')], '')] });
  assert.deepEqual(hits(f, 'L5X030'), ['L5X030 P/R']);
  assert.deepEqual(hits(f, 'L5X033'), ['L5X033 P']);
});

test('L5X031 fires for an uncommented rung and uses the rung number', () => {
  const f = lint({ programs: [program('P', [], [rll('R', [rung(0, 'NOP();'), rung(10, 'NOP();', ''), rung(2, 'NOP();', '')])])] });
  assert.deepEqual(hits(f, 'L5X031'), ['L5X031 P/R rung 2', 'L5X031 P/R rung 10']);
});

test('L5X032 fires below the limit, not at exactly 50 percent, and not for n/a', () => {
  const half = rll('Half', [rung(0, 'NOP();'), rung(1, 'NOP();', '')]);
  const third = rll('Third', [rung(0, 'NOP();'), rung(1, 'NOP();', ''), rung(2, 'NOP();', '')]);
  const none = rll('None', []);
  const f = lint({ programs: [program('P', [], [half, third, none])] });
  assert.deepEqual(hits(f, 'L5X032'), ['L5X032 P/Third']);
  assert.equal(f.find((x) => x.id === 'L5X032').message, 'comment coverage 33.3% is below 50%');
});

test('L5X032 uses the limit from the rules file', () => {
  const half = rll('Half', [rung(0, 'NOP();'), rung(1, 'NOP();', '')]);
  const f = lint({ programs: [program('P', [], [half])] }, { cfg: { ...naming.load(), min_rung_comment_pct: 60 } });
  assert.equal(f.find((x) => x.id === 'L5X032').message, 'comment coverage 50.0% is below 60%');
});

test('ST line coverage counts all three comment styles', () => {
  const lines = ['// a', '(* b *)', '/* c */', 'x := 1;'];
  const f = lint({ tags: [tag('X', 'ExternalAccess="None"')], programs: [program('P', [], [st('S', lines)])] });
  assert.deepEqual(hits(f, 'L5X032'), []);
  assert.deepEqual(hits(f, 'L5X041'), []);
});

test('L5X034 is off by default and on with enable', () => {
  const opts = { tags: [tag('NoDesc')] };
  assert.deepEqual(hits(lint(opts), 'L5X034'), []);
  assert.deepEqual(hits(lint(opts, { enable: ['l5x034'] }), 'L5X034'), ['L5X034 NoDesc']);
  assert.deepEqual(hits(lint({ tags: [tag('Has', '', desc('d'))] }, { enable: ['L5X034'] }), 'L5X034'), []);
});

test('L5X040 fires for a missing alias target and follows member and index forms', () => {
  const f = lint({ tags: [tag('Base_Arr', 'ExternalAccess="None"'),
    '<Tag Name="Good" TagType="Alias" AliasFor="Base_Arr[3].Bit"/>',
    '<Tag Name="Bad" TagType="Alias" AliasFor="Nope.Bit"/>',
    '<Tag Name="Empty" TagType="Alias"/>'] });
  assert.deepEqual(hits(f, 'L5X040'), ['L5X040 Bad', 'L5X040 Empty']);
});

test('an alias reference marks the base tag as used', () => {
  const f = lint({ tags: [tag('Base', 'ExternalAccess="None"'), '<Tag Name="Al" TagType="Alias" AliasFor="Base" ExternalAccess="None"/>'],
    programs: [program('P', [], [usesAll('Al')])] });
  assert.deepEqual(hits(f, 'L5X001'), []);
});

test('L5X041 fires for unknown operands once per routine and accepts AOI and data type names', () => {
  const r = rll('R', [rung(0, 'Pump(Ghost,Mix_T,16#FF,1.5e3);'), rung(1, 'XIC(ghost)XIC(Ghost2);')]);
  const f = lint({ aois: ['Pump'], dataTypes: ['Mix_T'], programs: [program('P', [], [r])] });
  assert.deepEqual(hits(f, 'L5X041'), ['L5X041 P/R rung 0', 'L5X041 P/R rung 1']);
  assert.equal(f.filter((x) => x.id === 'L5X041')[1].message, "operand 'Ghost2' is not a declared tag");
});

test('L5X041 ignores ST comments, strings and keywords, including multi-line comments', () => {
  const lines = ['(* Ghost1', 'Ghost2 *) IF TRUE THEN', "msg_not_tag := 'Ghost3';", 'END_IF;'];
  const f = lint({ tags: [tag('msg_not_tag', 'ExternalAccess="None"')], programs: [program('P', [], [st('S', lines)])] });
  assert.deepEqual(hits(f, 'L5X041'), []);
});

test('program tag shadows a controller tag of the same name', () => {
  const f = lint({ tags: [tag('Shared', 'ExternalAccess="None"')], programs: [program('P', [tag('Shared', 'ExternalAccess="None"')], [usesAll('Shared')])] });
  assert.deepEqual(hits(f, 'L5X001'), ['L5X001 Shared']);
});

test('L5X091 fires for SFC, unknown and untyped routines and skips their checks', () => {
  const routines = ['<Routine Name="Seq" Type="SFC"/>', '<Routine Name="Odd" Type="XYZ"/>', '<Routine Name="Bare"/>'];
  const f = lint({ programs: [program('P', [], routines)] });
  assert.deepEqual(hits(f, 'L5X091'), ['L5X091 P/Bare', 'L5X091 P/Odd', 'L5X091 P/Seq']);
  assert.equal(f.find((x) => x.location === 'P/Bare' && x.id === 'L5X091').message, 'untyped routine not analyzed; L5X001 results may be incomplete');
});

test('FBD operands count as references', () => {
  const fbd = '<Routine Name="F" Type="FBD"><Description>d</Description><FBDContent><Sheet><IRef Operand="In_Tag"/><ORef Operand="Out_Tag.Bit"/></Sheet></FBDContent></Routine>';
  const f = lint({ tags: [tag('In_Tag', 'ExternalAccess="None"'), tag('Out_Tag', 'ExternalAccess="None"')], programs: [program('P', [], [fbd])] });
  assert.deepEqual(hits(f, 'L5X001'), []);
});

test('findings sort by rule ID and by natural location order', () => {
  const rungs = Array.from({ length: 11 }, (_, i) => rung(i, 'NOP();', ''));
  const f = lint({ programs: [program('P', [], [rll('R', rungs)])] });
  const nums = f.filter((x) => x.id === 'L5X031').map((x) => Number(x.location.split(' ').pop()));
  assert.deepEqual(nums, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const ids = f.map((x) => x.id);
  assert.deepEqual(ids, [...ids].sort());
});
