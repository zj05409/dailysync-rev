// Run existing upstream operations without password fallback or external alerts.
const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');

function observe(phase) {
  const state = { phase, state: 'running', startedAt: new Date().toISOString() };
  let completed = false;
  let limited = false;
  let blocked = false;
  return {
    state,
    get blocked() { return blocked; },
    line(text) {
      blocked ||= text.includes('did not provide Privacy Consent');
      limited ||= /HTTP 429|status code 429|Too Many Requests/i.test(text);
      let m = text.match(/迁移进度\].*?(\d+)\/(\d+) \(/);
      if (m) Object.assign(state, { processed: +m[1], totalEstimate: +m[2] });
      m = text.match(/迁移结束：共处理 (\d+) 条（成功 (\d+)，重复跳过 (\d+)，失败 (\d+)）/);
      if (m) {
        Object.assign(state, { processed: +m[1], uploaded: +m[2], duplicate: +m[3], failed: +m[4] });
        completed = true;
      }
      if (phase === 'history' && text.includes('国区没有待迁移的活动')) {
        Object.assign(state, { processed: 0, uploaded: 0, duplicate: 0, failed: 0 });
        completed = true;
      }
      m = text.match(/同步完成：新增 (\d+) 条（重复 (\d+) 条）/);
      if (m) {
        Object.assign(state, { uploaded: +m[1], duplicate: +m[2], failed: 0 });
        completed = true;
      }
      if (phase === 'sync' && text.includes('没有要同步的活动内容')) {
        Object.assign(state, { uploaded: 0, duplicate: 0, failed: 0 });
        completed = true;
      }
      m = text.match(/同步结束：新增 (\d+) 条，重复 (\d+) 条，失败 (\d+) 条/);
      if (m) {
        Object.assign(state, { uploaded: +m[1], duplicate: +m[2], failed: +m[3] });
        completed = true;
      }
    },
    result(exitCode = 0) {
      const ok = completed && !state.failed && !exitCode;
      return { ...state, state: blocked ? 'blocked' : ok ? 'completed' : 'failed', rateLimited: limited,
        ...(blocked ? { reason: 'global_privacy_consent_required' } : {}) };
    },
  };
}

async function main(phase) {
  if (!['history', 'sync'].includes(phase)) throw new Error('Expected history or sync');
  const credentials = process.env.LOGIN_DIR || '/private-login';
  const read = name => fs.readFileSync(path.join(credentials, name), 'utf8');
  process.env.GARMIN_CN_PERSONAL_API_KEY = read('cn-api-key').trim();
  process.env.GARMIN_USERNAME = read('cn'); // Existing database session namespace only.
  process.env.GARMIN_GLOBAL_USERNAME = read('world');
  process.env.GARMIN_GLOBAL_PASSWORD = read('worldp');
  delete process.env.GARMIN_PASSWORD;
  delete process.env.GARMIN_PASSWORD_DEFAULT;
  process.env.GARMIN_SYNC_WELLNESS = 'false';
  process.env.GARMIN_WELLNESS_MIGRATE_DAYS = '0';
  process.env.GARMIN_MIGRATE_START = '0';
  process.env.GARMIN_MIGRATE_NUM = '50';
  process.env.GARMIN_MIGRATE_AUTO_PAGE = 'true';
  const statusFile = '/app/db/macmini-status.json';
  const observer = observe(phase);
  const save = state => {
    fs.writeFileSync(`${statusFile}.tmp`, JSON.stringify(state) + '\n', { mode: 0o600 });
    fs.renameSync(`${statusFile}.tmp`, statusFile);
  };
  for (const method of ['log', 'warn', 'error']) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      const wasBlocked = observer.blocked;
      observer.line(util.format(...args));
      save(observer.state);
      original(...args);
      if (!wasBlocked && observer.blocked) throw new Error('Global privacy consent required');
    };
  }
  save(observer.state);
  try {
    require('ts-node/register');
    const { getPersonalApiClient } = require('../../src/utils/garmin_personal');
    const { getGaminGlobalClient } = require('../../src/utils/garmin_global');
    const { migrateGarminCNActivities2GarminGlobal, syncGarminCNActivities2GarminGlobal } = require('../../src/utils/garmin_cn');
    const source = await getPersonalApiClient('CN');
    if (!source) throw new Error('Personal API key is required; no password fallback');
    const target = await getGaminGlobalClient();
    if (!target) throw new Error('Global authentication failed');
    await (phase === 'history' ? migrateGarminCNActivities2GarminGlobal : syncGarminCNActivities2GarminGlobal)(source, target);
  } catch (error) {
    // stdout/stderr are redirected to a private local log by worker.sh.
    console.error(error);
    process.exitCode = 1;
  }
  const result = observer.result(process.exitCode || 0);
  save(result);
  process.exitCode = result.state === 'blocked' ? 78 : result.state === 'completed' ? 0 : result.rateLimited ? 75 : 1;
}

module.exports = { observe };
if (require.main === module) main(process.argv[2]).catch(() => { process.exitCode = 1; });
