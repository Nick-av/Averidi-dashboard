'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('POC is isolated from the production application dependency manifest', () => {
  assert.equal(manifest.name, 'averidi-desktop-shell-poc');
  assert.equal(manifest.devDependencies.electron, '45.5.0');
  assert.equal(manifest.devDependencies['electron-builder'], '26.18.0');
});

test('renderer uses a private secure application protocol', () => {
  assert.match(main, /registerSchemesAsPrivileged/);
  assert.match(main, /protocol\.handle\('averidi-poc'/);
  assert.match(main, /target\.hostname !== APP_HOST/);
  assert.match(main, /cache-control': 'no-store'/);
});

test('renderer security settings stay locked down', () => {
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /webSecurity: true/);
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(main, /will-navigate/);
  assert.match(main, /setPermissionRequestHandler/);
  assert.match(main, /setPermissionCheckHandler/);
});

test('proof of concept explicitly disclaims database and offline application functionality', () => {
  assert.match(html, /does not connect to a database/);
  assert.match(html, /does not start the Dashboard server or worker/);
});
