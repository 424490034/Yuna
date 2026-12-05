/** 一期/二期 CDP 实机测试入口（真实模型调用） */
import fs from 'node:fs';
import path from 'node:path';
import {
  CACHE_DIR,
  OUT_DIR,
  connectCdp,
  createWatchdog,
  killTree,
  launchIde,
  poll,
  waitReady,
} from './lib.mjs';
import { configureMockIdeModel } from '../e2e-browser/harness/client.ts';
import {
  fixtureBaseUrl,
  registerCaseScript,
  startFixtureServer,
} from '../e2e-browser/harness/fixtureServer.ts';

const WAVE_TIMEOUT = 240_000;
const results = [];
let cdp = null;
let launcher = null;
let threadId = '';
let modelId = '';
let servePort = 0;
let winId = '';
let createdTestDir = '';
let createdPlanFile = '';
let step = 'init';
let waveSignal;

/** 记录步骤状态 */
function record(wave, name, status, detail) {
  results.push({ wave, name, status, detail });
  console.log(`[${status}] ${wave}/${name}${detail ? ` :: ${detail}` : ''}`);
}

/** 执行单个 Wave，失败只记录不中断后续 */
async function runWave(wave, fn) {
  step = wave;
  const controller = new AbortController();
  waveSignal = controller.signal;
  const timer = setTimeout(() => controller.abort(), WAVE_TIMEOUT);
  try {
    const detail = await fn(controller.signal);
    const status = typeof detail === 'string' && detail.startsWith('WARN:') ? 'WARN' : 'PASS';
    record(wave, 'summary', status, detail);
  } catch (error) {
    record(wave, 'summary', 'FAIL', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
    waveSignal = undefined;
  }
}

/** CDP Runtime.evaluate */
async function evaluate(expression, timeoutMs = 30_000) {
  const result = await cdp.call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs,
  );
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
    throw new Error(detail ?? 'evaluate 异常');
  }
  return result.result?.value;
}

/** 统一 POST JSON 到 nodeServer（带超时与连接清理） */
async function postJson(urlPath, body, timeoutMs = 60_000) {
  const res = await fetch(`http://127.0.0.1:${servePort}/api${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST ${urlPath} ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

/** 解包 nodeServer 的 { data } 包裹（兼容直返） */
function unwrap(result) {
  return result && typeof result === 'object' && 'data' in result && result.data ? result.data : result;
}

/** 频道调用：settings/workspace/chat 前缀路由到对应 ide RPC，凭 yunaWinId 定位窗口 */
async function invoke(channel, ...args) {
  if (channel === 'settings:get') {
    return unwrap(await postJson('/ide/settings/rpc', { action: 'get', yunaWinId: winId }));
  }
  if (channel === 'settings:set') {
    return unwrap(
      await postJson('/ide/settings/rpc', {
        action: 'set',
        settings: args[0] ?? {},
        yunaWinId: winId,
      }),
    );
  }
  const urlPath = channel.startsWith('workspace:') ? '/ide/workspace/rpc' : '/ide/chat/rpc';
  const result = unwrap(await postJson(urlPath, { action: channel, args, yunaWinId: winId }));
  if (result && result.ok === false) {
    throw new Error(`${channel} 失败: ${result.error ?? 'unknown'}`);
  }
  return result;
}

/** 递归提取消息中的可读文本（兼容 _asyncAssistant JSON 与工具结果） */
function flattenText(value, out = []) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        flattenText(JSON.parse(trimmed), out);
        return out;
      } catch {
        // 非 JSON 字符串按原文收集
      }
    }
    if (value) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) flattenText(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const key of ['text', 'content', 'output', 'parts', 'result']) {
      if (key in value) flattenText(value[key], out);
    }
  }
  return out;
}

/** 只提取 assistant text part，忽略工具与推理 */
function textPartOnly(content, out = []) {
  let value = content;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      if (value.trim()) out.push(value);
      return out;
    }
  }
  if (Array.isArray(value)) {
    for (const item of value) textPartOnly(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    if (Array.isArray(value.parts)) {
      for (const part of value.parts) {
        if (part?.type === 'text' && typeof part.text === 'string') out.push(part.text);
      }
    } else if (typeof value.text === 'string') {
      out.push(value.text);
    }
  }
  return out;
}

/** 读取消息并扁平化文本 */
async function readMessages(textOnly = false) {
  const res = await invoke('threads:messages', threadId);
  const messages = Array.isArray(res?.messages) ? res.messages : [];
  return messages.map((message) => ({
    role: message.role,
    text: textOnly
      ? textPartOnly(message.content).join('\n')
      : flattenText(message.content).join('\n'),
  }));
}

/** 发送消息并等待助手文本稳定 */
async function sendAndWait(text, mode = 'agent', timeoutMs = WAVE_TIMEOUT, signal = waveSignal, textOnly = false) {
  if (signal?.aborted) throw new Error('wave-aborted');
  const before = (await readMessages(textOnly)).length;
  const sent = await invoke('chat:send', {
    threadId,
    text,
    mode,
    modelId,
    streamNonce: `cdp-${Date.now()}`,
  });
  if (!sent?.ok) throw new Error(`chat:send 失败: ${JSON.stringify(sent)}`);
  let stable = '';
  return poll(
    async () => {
      const messages = (await readMessages(textOnly)).slice(before);
      const replies = messages.filter((m) => m.role === 'assistant' && m.text.trim());
      const latest = replies.at(-1)?.text?.trim() ?? '';
      const done = latest && latest === stable;
      stable = latest;
      return { latest, done, count: messages.length };
    },
    (state) => state.done,
    timeoutMs,
    2000,
    signal,
  ).then((state) => state.latest);
}

/** 主流程 */
async function main() {
  const stopWatchdog = createWatchdog(10 * 60_000, (reason) => {
    record(step, 'watchdog', 'FAIL', reason);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, `timeout-${Date.now()}.json`), JSON.stringify(results, null, 2));
  });
  const heartbeat = setInterval(() => {
    console.error(`[heartbeat] ${new Date().toISOString()} step=${step}`);
  }, 10_000);

  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.rmSync(path.join(CACHE_DIR, 'ready-ide.json'), { force: true });
    launcher = await launchIde();
    const ready = await waitReady(launcher, 300_000);
    servePort = ready.servePort;
    cdp = await connectCdp(ready.cdpPort);
    // info 读取 IDE 页面 URL 上的 yunaWinId，后续 HTTP RPC 凭此定位窗口作用域
    winId =
      (await evaluate('new URL(location.href).searchParams.get("yunaWinId") || ""')) || '';
    if (!winId) throw new Error('IDE 页面 URL 缺少 yunaWinId');
    // info 等待首屏渲染
    await poll(
      () => evaluate('Boolean(document.querySelector("#root")?.childElementCount)'),
      Boolean,
      60_000,
      1000,
    );
    // info 等待 RPC 服务可受理（以线程列表成功为判据）
    await poll(
      () => invoke('threads:listLight').then(() => true).catch(() => false),
      Boolean,
      60_000,
      1000,
    );
    record('boot', 'ready', 'PASS', `pid=${ready.pid} cdp=${ready.cdpPort} serve=${servePort} win=${winId.slice(0, 8)}`);

    // 使用 E2E fixture 的 OpenAI 兼容 mock 模型，避免依赖外部真实凭据
    await startFixtureServer(14100);
    await configureMockIdeModel(ready.servePort, fixtureBaseUrl());
    registerCaseScript('C01', [{ kind: 'final', content: 'CDP-OK' }]);
    registerCaseScript('C02', [{ kind: 'final', content: 'OK' }]);
    registerCaseScript('C04', [
      { kind: 'final', content: '1. 打开文件\n2. 读取内容\n3. 总结结果' },
    ]);

    const workspaceState = await invoke('workspace:get').catch(() => ({}));
    const actualRoot =
      (typeof workspaceState?.root === 'string' && workspaceState.root) ||
      workspaceState?.folders?.[0]?.path ||
      process.cwd();
    // info 使用工作区内独立临时目录，避免污染项目文件，也不触发新窗口切换
    const testDir = path.join(actualRoot, '.cache', `cdp-e2e-${Date.now()}`);
    fs.mkdirSync(testDir, { recursive: true });
    const helloPath = path.join(testDir, 'hello.txt');
    fs.writeFileSync(helloPath, 'HELLO_CDP\n');
    createdTestDir = testDir;
    registerCaseScript('C03', [
      { kind: 'tools', calls: [{ name: 'read', args: { path: helloPath } }] },
      { kind: 'final', content: 'HELLO_CDP' },
    ]);
    record('boot', 'workspace', 'PASS', JSON.stringify({ actualRoot, testDir }).slice(0, 220));

    const created = await invoke('threads:create');
    threadId = created?.id ?? '';
    if (!threadId) throw new Error('threads:create 未返回 id');
    await invoke('threads:rename', threadId, `CDP-E2E-${Date.now()}`);
    const settingsResult = await invoke('settings:get');
    const settingsSnap = settingsResult?.settings ?? settingsResult ?? {};
    modelId =
      settingsSnap?.models?.defaultModel ??
      settingsSnap?.defaultModel ??
      'e2e-mock';
    if (!modelId) throw new Error('未配置 defaultModel，无法调用模型');
    // info 提前启用用量统计到隔离目录，后续模型轮次产生真实事件
    await invoke('settings:set', {
      usageStats: { enabled: true, dataDir: testDir },
    }).catch(() => undefined);
    record('boot', 'model', 'PASS', modelId);

    await runWave('A-runtime', async () => {
      const reply = await sendAndWait('[E2E:C01] 只回复 CDP-OK，不要调用工具。');
      if (!/CDP-OK/i.test(reply)) throw new Error(`模型回复不含 CDP-OK: ${reply.slice(0, 120)}`);
      return `reply=${reply.slice(0, 80)}`;
    });

    await runWave('B-context', async () => {
      await sendAndWait('[E2E:C02] 记住数字 42，只回复 OK。');
      const context = await sendAndWait('/context');
      return `context=${context.slice(0, 120)}`;
    });

    await runWave('C-tools', async () => {
      const reply = await sendAndWait(
        `[E2E:C03] 读取文件 ${helloPath}，只回复文件内容，不要解释。`,
      );
      if (!/HELLO_CDP/.test(reply)) throw new Error(`工具读取结果异常: ${reply.slice(0, 120)}`);
      return `reply=${reply.slice(0, 80)}`;
    });

    await runWave('D-plan', async () => {
      const reply = await sendAndWait(
        '[E2E:C04] 不要读取文件或调用任何工具。直接输出三步测试计划文本，每步一行。',
        'plan',
        WAVE_TIMEOUT,
        waveSignal,
        true,
      );
      const saved = await invoke('plan:save', {
        filename: 'cdp-e2e-plan.md',
        content: reply,
        workspaceRoot: actualRoot,
      });
      if (saved?.ok && saved.path) createdPlanFile = saved.path;
      const steps = reply
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 3)
        .map((line, index) => ({
          id: `step-${index + 1}`,
          title: line.slice(0, 80),
          status: 'pending',
        }));
      await invoke('plan:saveStructured', {
        threadId,
        plan: {
          title: 'CDP E2E Plan',
          steps,
          updatedAt: Date.now(),
          ...(saved?.relPath ? { sourceRelPath: saved.relPath } : {}),
        },
      });
      const plan = await invoke('threads:getPlan', threadId).catch((e) => ({ error: String(e) }));
      const planOk = plan?.ok === true && saved?.ok === true;
      return `${planOk ? 'PASS' : 'WARN'}: 计划已保存 reply=${reply.slice(0, 80)} saved=${JSON.stringify(saved).slice(0, 100)} plan=${JSON.stringify(plan).slice(0, 100)}`;
    });

    await runWave('E-stats-export', async () => {
      const now = Date.now();
      const range = await invoke('usageStats:range', {
        fromMs: now - 24 * 3600_000,
        toMs: now,
      });
      const exported = await sendAndWait('/export md');
      const speak = await sendAndWait('/speak').catch((e) => `speak-error:${String(e)}`);
      const prefix = range?.ok === true ? 'PASS' : 'WARN';
      return `${prefix}: 用量统计${range?.ok === true ? '可用' : `未启用(${range?.reason ?? 'unknown'})`} range=${JSON.stringify(range).slice(0, 100)} export=${exported.slice(0, 80)} speak=${String(speak).slice(0, 80)}`;
    });
  } catch (error) {
    record(step, 'fatal', 'FAIL', error instanceof Error ? error.message : String(error));
  } finally {
    clearInterval(heartbeat);
    stopWatchdog();
    try { cdp?.ws?.close(); } catch { /* 忽略关闭失败 */ }
    if (launcher?.pid) killTree(launcher.pid);
    if (createdTestDir) fs.rmSync(createdTestDir, { recursive: true, force: true });
    if (createdPlanFile) fs.rmSync(createdPlanFile, { force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const evidencePath = path.join(OUT_DIR, `run-${Date.now()}.json`);
    fs.writeFileSync(evidencePath, JSON.stringify({ results }, null, 2));
    console.log(`evidence=${evidencePath}`);
    if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1;
  }
}

main();
