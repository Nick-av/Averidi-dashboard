import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const scenarios = [
  { engine: 'chromium', viewport: 'desktop' },
  { engine: 'chromium', viewport: 'tablet' },
  { engine: 'chromium', viewport: 'mobile' },
  { engine: 'firefox', viewport: 'desktop' },
  { engine: 'webkit', viewport: 'desktop' }
];
let failed = false;
for (const scenario of scenarios) {
  console.log('\n=== Averidi customer-journey acceptance: ' + scenario.engine + ' / ' + scenario.viewport + ' ===');
  const env = {
    ...process.env,
    DASHBOARD_BROWSER_ENGINE: scenario.engine,
    DASHBOARD_BROWSER_JOURNEY_VIEWPORT: scenario.viewport
  };
  if (process.env.DASHBOARD_BROWSER_A11Y_REPORT_DIRECTORY) {
    const directory = process.env.DASHBOARD_BROWSER_A11Y_REPORT_DIRECTORY;
    await mkdir(directory, { recursive: true });
    env.DASHBOARD_BROWSER_A11Y_REPORT = path.join(directory, scenario.engine + '-' + scenario.viewport + '-accessibility.json');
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
    console.error('FAIL: ' + scenario.engine + ' / ' + scenario.viewport + ' customer-journey acceptance exited with ' + code);
    failed = true;
    continue;
  }
  console.log('PASS: ' + scenario.engine + ' / ' + scenario.viewport + ' complete customer-journey acceptance');
}
if (failed) process.exitCode = 1;
else console.log('\nPASS: full customer journey on Chromium desktop/tablet/mobile and Firefox/WebKit desktop.');
