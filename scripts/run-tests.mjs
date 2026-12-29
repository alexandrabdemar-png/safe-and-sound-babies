// Runs Vitest and keeps every run as a JSON report, with a summary in the
// app's private admin test log when an admin is signed into the test browser.
// Run `lovable auth-session --json --self` first to record it in Lovable Cloud.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const id = randomUUID();
const dir = 'test-results';
mkdirSync(dir, { recursive: true });
const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${id}.json`);
const result = spawnSync('bunx', ['vitest', 'run', '--maxWorkers=2', '--reporter=default', '--reporter=json', `--outputFile=${file}`, ...process.argv.slice(2)], { stdio: 'inherit' });
if (!existsSync(file)) process.exit(result.status ?? 1);
const report = JSON.parse(readFileSync(file, 'utf8'));
const status = report.numFailedTests ? 'fail' : report.numPendingTests ? 'warn' : 'pass';
const checks = [{
  key: 'automated-tests', label: 'Automated feature tests', status,
  detail: `${report.numPassedTests} passed, ${report.numFailedTests} failed, ${report.numPendingTests} skipped, across ${report.testResults.length} files.`,
}];
for (const file of report.testResults) {
  const failed = file.assertionResults.filter((a) => a.status === 'failed');
  checks.push({
    key: file.name.replace(process.cwd() + '/', ''),
    label: file.name.replace(process.cwd() + '/', ''),
    status: failed.length ? 'fail' : 'pass',
    detail: failed.length ? failed.map((a) => a.fullName).join('; ') : `${file.assertionResults.length} tests passed.`,
  });
}
let logged = false;
try {
  const authFile = join(homedir(), '.cache/lovable-auth/session.json');
  if (!existsSync(authFile)) throw new Error('No signed-in admin test session.');
  const auth = JSON.parse(readFileSync(authFile, 'utf8'));
  const env = Object.fromEntries(readFileSync('.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => {
    const i = l.indexOf('=');return [l.slice(0,i), l.slice(i+1).replace(/^['"]|['"]$/g,'')];
  }));
  const res = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/record_feature_tests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${auth.access_token}` },
    body: JSON.stringify({ p_run_id: id, p_status: status, p_checks: checks }),
  });
  if (!res.ok) throw new Error(`Test log returned ${res.status}.`);
  logged = true;
  console.log('Saved to Profile → Test log.');
} catch (e) {
  console.warn('Not saved to the app test log:', e.message);
  console.warn('The complete result is still saved at', file);
}
writeFileSync(file + '.summary.json', JSON.stringify({ id, status, checks, logged }, null, 2));
process.exit(result.status ?? 1);
