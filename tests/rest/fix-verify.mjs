/**
 * 3 项已知缺陷修复验证脚本
 * m-5: manage-api 壁纸设置 reset/sync/toggle 白名单
 * k-7: aiKK model/current 改用配置读取当前模型
 * k-8: aiKK model/next / model/switch 改用配置写入切换模型
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const port = 13114;
const base = `http://127.0.0.1:${port}`;
const openClawConfigPath = join(homedir(), '.openclaw', 'openclaw.json');

/** 结果记录 */
const results = [];
/** 测试临时壁纸 ID */
const testWallpaperId = `rest-fix-${Date.now()}`;

/** 记录结果 */
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} -> ${detail}`);
}

/** POST JSON 请求 */
async function postJson(path, body) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    data = raw;
  }
  return { status: res.status, data, raw };
}

/** 读取 openclaw.json 中默认模型 primary */
function readPrimaryModel() {
  try {
    const raw = JSON.parse(readFileSync(openClawConfigPath, 'utf-8'));
    const agents = raw.agents ?? {};
    const defaults = agents.defaults ?? {};
    const model = defaults.model ?? {};
    return typeof model.primary === 'string' ? model.primary : '';
  } catch {
    return '';
  }
}

/** 写回 openclaw.json 默认模型 primary（恢复用） */
function writePrimaryModel(primary) {
  const raw = JSON.parse(readFileSync(openClawConfigPath, 'utf-8'));
  const agents = raw.agents ?? {};
  const defaults = agents.defaults ?? {};
  defaults.model = { primary, fallbacks: defaults.model?.fallbacks ?? [] };
  agents.defaults = defaults;
  raw.agents = agents;
  writeFileSync(openClawConfigPath, JSON.stringify(raw, null, 2), 'utf-8');
}

/** 确保 Gateway 处于 running 状态 */
async function ensureGatewayRunning() {
  for (let i = 0; i < 30; i += 1) {
    const s = await postJson('/api/openclaw/gateway/status', {});
    if (s.status === 200 && s.data?.state === 'running') return true;
    await new Promise((resolve) => setTimeout(resolve, 4000));
    try {
      await postJson('/api/openclaw/gateway/start', {});
    } catch {
      /* 启动请求可能超时，忽略并继续轮询 */
    }
  }
  return false;
}

// ============ 0. 记录测试前默认模型 ============
const originPrimary = readPrimaryModel();
console.log(`测试前默认模型 primary = ${originPrimary || '(空)'}`);

// ============ 1. m-5 白名单 ============
console.log('\n--- m-5 manage-api 壁纸设置 ---');
{
  const r = await postJson('/manage-api/wallpaper/macos-settings/reset', {
    wallpaperId: testWallpaperId,
  });
  const ok = r.status === 200 && r.data?.data?.wallpaperId === testWallpaperId;
  record('m-5 壁纸设置重置', ok, `status=${r.status}`);
}
{
  const r = await postJson('/manage-api/wallpaper/macos-settings/sync/toggle', {
    wallpaperId: testWallpaperId,
    syncEnabled: false,
  });
  const ok = r.status === 200 && !!r.data?.data;
  record('m-6 壁纸设置同步开关', ok, `status=${r.status}`);
}

// ============ 2. k-7 model/current ============
console.log('\n--- k-7 aiKK model/current ---');
const gatewayUp = await ensureGatewayRunning();
record('前置 Gateway 运行', gatewayUp, gatewayUp ? 'running' : 'FAILED');

{
  const r = await postJson('/api/ai/aiKK/model/current', {});
  const ok = r.status === 200 && r.data?.success === true && !!r.data?.model;
  const model = r.data?.model;
  record('k-7 获取当前模型', ok, `id=${model?.id ?? '?'} provider=${model?.provider ?? '?'}`);
}

// ============ 3. k-8 model/next + model/switch ============
console.log('\n--- k-8 aiKK model/next / model/switch ---');
{
  const r = await postJson('/api/ai/aiKK/model/next', {});
  const ok = r.status === 200 && r.data?.success === true && !!r.data?.model;
  const model = r.data?.model;
  record('k-8 切换到下一个模型', ok, `id=${model?.id ?? '?'} provider=${model?.provider ?? '?'}`);
}
{
  const r = await postJson('/api/ai/aiKK/model/switch', {
    modelId: originPrimary.includes('/') ? originPrimary : 'gpt-5.4',
  });
  const ok = r.status === 200 && r.data?.success === true && !!r.data?.model;
  const model = r.data?.model;
  record('k-9 切换指定模型', ok, `id=${model?.id ?? '?'} error=${r.data?.error ?? '无'}`);
}

// ============ 4. 恢复默认模型 ============
console.log('\n--- 恢复配置 ---');
writePrimaryModel(originPrimary || '');
const restored = readPrimaryModel();
record('恢复默认模型 primary', restored === originPrimary, `primary=${restored || '(空)'}`);

// ============ 5. 汇总 ============
const passed = results.filter((r) => r.ok).length;
const total = results.length;
console.log(`\n通过 ${passed}/${total}`);
writeFileSync(
  new URL('./.fix-report.json', import.meta.url),
  JSON.stringify(
    { passed, total, generatedAt: new Date().toISOString(), results },
    null,
    2,
  ),
  'utf-8',
);
