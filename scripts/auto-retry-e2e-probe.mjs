#!/usr/bin/env node
/**
 * 3b 端到端实测：autoRetryGateCore 轮次自动重试门（MAX=3）真实生效。
 *
 * 方法（照 context-gov-warn-probe.mjs 的 RPC 骨架）：
 * 1. 把**两个配置源**的 baseUrl 都注入死端口 http://127.0.0.1:59999：
 *    - settings.models.providers[].baseURL（IDE 路径）
 *    - provider-service 账号库 ProviderAccount.baseUrl（AiRuntimeCore 实际读取源，经 /openclaw/providers/upsert）
 *    （首轮实测只注入 IDE settings 未生效——chat 仍用真实端点成功返回，故本轮双源注入）
 * 2. 等异步缓存落定（refreshOpenClawAccountCache / clearConfigCache）
 * 3. 建线程 + 设模型 + chat:send（mode:'agent'）→ 连接 127.0.0.1:59999 必败 → 触发自动重试
 * 4. 读 ai.log 断言：该 thread 出现 attempt=1/3..3/3，且**不出现** attempt=4（MAX=3 门停）
 * 5. 恢复两处原 baseUrl
 *
 * 用法：node scripts/auto-retry-e2e-probe.mjs [servePort]
 * 前置：start:debug:ide 实例已起且 nodeServer 端口在听（按端口监听判定，勿信 ready-ide.json）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVE_PORT = Number(process.argv[2] ?? 13114);
const DEAD_BASE_URL = 'http://127.0.0.1:59999';
const WIN_ID = 'ide-probe-autoretry';

async function rpc(url, body, method = 'POST') {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  return resp.json();
}

function findAiLog() {
  const root = process.env.ProgramData || process.env.SystemDrive || '/';
  const programData = os.platform() === 'win32' ? path.join(root, 'YuanPlatform-Dev') : path.join('/', 'YuanPlatform-Dev');
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const p = path.join(programData, 'logFolder', dateStr, 'ai.log');
  return fs.existsSync(p) ? p : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readSettings() {
  const r = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
  return r.settings ?? {};
}
async function writeSettings(patch) {
  const r = await rpc('/ide/settings/rpc', { action: 'set', settings: patch, yunaWinId: WIN_ID });
  if (!r.ok) throw new Error(`settings set 失败: ${r.error}`);
}

try {
  // 1A. IDE settings 路径：注入所有 provider 的 baseURL
  const settings = await readSettings();
  const providers = settings?.models?.providers;
  const savedProviders = Array.isArray(providers) ? providers.map((p) => ({ id: p.id, baseURL: p.baseURL ?? null })) : [];
  if (Array.isArray(providers) && providers.length > 0) {
    await writeSettings({
      models: {
        ...settings.models,
        providers: providers.map((p) => ({ ...p, baseURL: DEAD_BASE_URL })),
      },
    });
  }
  console.log(JSON.stringify({ step: 'inject-settings', count: savedProviders.length }));

  // 1B. provider-service 账号库路径（AiRuntimeCore resolveSafeBaseUrl(account.baseUrl) 实际读取源）
  const accounts = await rpc('/openclaw/provider-accounts', {}, 'GET');
  const accList = Array.isArray(accounts) ? accounts : (accounts?.accounts ?? []);
  const savedAccounts = accList.map((a) => ({ id: a.id, baseUrl: a.baseUrl ?? null }));
  for (const acc of savedAccounts) {
    const r = await rpc('/openclaw/providers/upsert', { providerId: acc.id, updates: { baseUrl: DEAD_BASE_URL } });
    if (r?.success === false) console.log(JSON.stringify({ warn: 'upsert-fail', id: acc.id, error: r.error }));
  }
  console.log(JSON.stringify({ step: 'inject-accounts', count: savedAccounts.length }));

  // 2. 等异步缓存落定
  await sleep(5000);

  // 3. 选模型 entry
  const entries = settings?.models?.entries;
  const entryId = Array.isArray(entries) && entries.length > 0 ? entries[0].id : undefined;
  if (!entryId) {
    console.log(JSON.stringify({ step: 'abort', reason: 'no-model-entry' }));
    process.exit(2);
  }

  // 4. 建线程 + 设模型
  const createResp = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
  if (!createResp.ok) throw new Error(`threads:create 失败: ${createResp.error}`);
  const threadId = createResp.id;
  await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, entryId], yunaWinId: WIN_ID });
  console.log(JSON.stringify({ step: 'create', threadId, entryId }));

  // 5. 发 agent 轮（连 127.0.0.1:59999 必败 → 触发自动重试）
  const sendResp = await rpc('/ide/chat/rpc', {
    action: 'chat:send',
    args: [{ threadId, text: 'ping', mode: 'agent', modelId: entryId }],
    yunaWinId: WIN_ID,
  });
  console.log(JSON.stringify({ step: 'send', ok: sendResp.ok, err: sendResp.error ?? null }));

  // 6. 等重试链跑完：传输层重试(3×~2s) + 门退避(0.5/1/2s) ×3 轮 ≈ 20s，
  //    叠加分类候选传输重试 ~14s 与前置耗时，留足余量（60s）
  await sleep(60000);

  // 7. 读 ai.log 断言 attempt 序列
  const logPath = findAiLog();
  if (!logPath) {
    console.log(JSON.stringify({ step: 'assert', result: 'NO_LOG' }));
    process.exit(3);
  }
  const logText = fs.readFileSync(logPath, 'utf8');
  const retryLines = logText.split('\n').filter((l) => l.includes('轮次瞬态失败自动重试') && l.includes(`thread=${threadId}`));
  const attempts = retryLines
    .map((l) => (l.match(/attempt=(\d+)\/(\d+)/) ?? []).slice(1, 3))
    .filter((m) => m.length === 2)
    .map((m) => Number(m[0]));
  const saw1 = attempts.includes(1);
  const saw2 = attempts.includes(2);
  const saw3 = attempts.includes(3);
  const saw4 = attempts.some((a) => a >= 4);
  const pass = saw1 && saw2 && saw3 && !saw4;

  // 8. 恢复两处原 baseUrl
  if (savedProviders.length > 0) {
    await writeSettings({
      models: {
        ...settings.models,
        providers: providers.map((p) => {
          const orig = savedProviders.find((s) => s.id === p.id);
          return { ...p, baseURL: orig ? orig.baseURL : p.baseURL };
        }),
      },
    });
  }
  for (const orig of savedAccounts) {
    if (orig.baseUrl) await rpc('/openclaw/providers/upsert', { providerId: orig.id, updates: { baseUrl: orig.baseUrl } });
  }
  console.log(JSON.stringify({ step: 'restore', settings: savedProviders.length, accounts: savedAccounts.length }));

  console.log(JSON.stringify({
    step: 'assert',
    result: pass ? 'PASS' : 'FAIL',
    threadId,
    logPath,
    attempts,
    saw1, saw2, saw3, saw4,
    retryLineCount: retryLines.length,
    detail: retryLines.map((l) => (l.match(/attempt=\d+\/\d+/) ?? [''])[0]),
  }, null, 2));
  process.exit(pass ? 0 : 1);
} catch (err) {
  console.log(JSON.stringify({ step: 'error', message: err?.message ?? String(err) }));
  process.exit(4);
}
