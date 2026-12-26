const test = require('node:test');
const assert = require('node:assert/strict');
const { observe } = require('./run.cjs');

test('partial migration failures must not mark history complete even with exit code zero', () => {
  const o = observe('history');
  o.line('迁移结束：共处理 15 条（成功 10，重复跳过 4，失败 1），失败明细见 log/private.log');
  assert.equal(o.result().state, 'failed');
  assert.equal(o.result().failed, 1);
});
test('successful and empty histories can complete, interrupted histories cannot', () => {
  const o = observe('history');
  assert.equal(o.result().state, 'failed');
  o.line('迁移结束：共处理 15 条（成功 10，重复跳过 5，失败 0），失败明细见 log/private.log');
  assert.equal(o.result().state, 'completed');
  assert.equal(o.result(1).state, 'failed');
  const empty = observe('history');
  empty.line('国区没有待迁移的活动');
  assert.equal(empty.result().state, 'completed');
});
test('incremental partial failures and rate limits are visible without exposing activity details', () => {
  const o = observe('sync');
  o.line('同步结束：新增 2 条，重复 1 条，失败 1 条；存在失败，同步游标未推进，下次同步将重试失败条目');
  o.line('Personal API 获取活动列表 失败: HTTP 429');
  assert.equal(o.result().state, 'failed');
  assert.equal(o.result().rateLimited, true);
  const empty = observe('sync');
  empty.line('没有要同步的活动内容, 最近的活动: 【private】');
  assert.equal(empty.result().state, 'completed');
  assert.equal(JSON.stringify(empty.result()).includes('private'), false);
});
test('privacy consent rejection blocks further unattended attempts', () => {
  const o = observe('history');
  o.line('上传失败: 错误: The user is from CN location, but did not provide Privacy Consent');
  assert.equal(o.blocked, true);
  assert.equal(o.result().state, 'blocked');
  assert.equal(o.result().reason, 'global_privacy_consent_required');
});
