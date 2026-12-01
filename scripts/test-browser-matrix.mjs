import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const engines = ['chromium', 'firefox', 'webkit'];
for (const engine of engines) {
  console.log('\n=== Averidi customer-journey acceptance: ' + engine + ' ===');
  const env = { ...process.env, DASHBOARD_BROWSER_ENGINE: engine };
  if (process.env.DASHBOARD_BROWSER_A11Y_REPORT_DIRECTORY) {
    const directory = process.env.DASHBOARD_BROWSER_A11Y_REPORT_DIRECTORY;
    await mkdir(directory, { recursive: true });
    env.DASHBOARD_BROWSER_A11Y_REPORT = path.join(directory, 'accessibility-' + engine + '.json');
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/test-bi-browser.mjs'], {
    cwd: process.cwd(),
    env,
    stdio: 'inherit'
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (status, signal) => resolve(status ?? (signal ? 1 : 0)));
  });
  if (code !== 0) {
    console.error('FAIL: ' + engine + ' customer-journey acceptance exited with ' + code);
    process.exitCode = Number(code) || 1;
    break;
  }
  console.log('PASS: ' + engine + ' complete customer-journey acceptance');
}
if (!process.exitCode) console.log('\nPASS: Chromium, Firefox and WebKit customer-journey acceptance.');
