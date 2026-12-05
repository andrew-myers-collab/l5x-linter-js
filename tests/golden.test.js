'use strict';
// One test per golden case: run the port in the case folder and compare with the expected files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./helpers');

const GOLDEN = path.join(ROOT, 'golden');
const lf = (s) => s.replace(/\r\n/g, '\n');
const cases = fs.readdirSync(GOLDEN, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

test('golden folder holds at least 3 cases', () => {
  assert.ok(cases.length >= 3);
});

for (const name of cases) {
  test(`golden ${name}`, () => {
    const dir = path.join(GOLDEN, name);
    const { args } = JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8'));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'cli.js'), ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(lf(r.stdout), lf(fs.readFileSync(path.join(dir, 'expected.out'), 'utf8')));
    assert.equal(r.status, Number(fs.readFileSync(path.join(dir, 'expected.code'), 'utf8').trim()));
  });
}
