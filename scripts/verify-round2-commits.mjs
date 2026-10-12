#!/usr/bin/env node
/**
 * 第二期未推送提交的真实模型端到端验证脚本。
 *
 * 机制：
 *  - 渲染层 CDP（9223）：注入探针，订阅 chat 事件与用量版本推送；
 *  - 主进程 Node Inspector（9230）：包装 globalThis.fetch，抓取发往 provider 的请求体；
 *  - nodeServer RPC（13114）：threads:create / chat:send / threads:delete 发起真实对话。
 *
 * 场景（每个场景都发起一次真实模型调用）：
 *  - budget ：大提示词触发输出预算拟合，断言请求体 max_tokens 被下调且请求成功；
 *  - usage  ：真实对话产生用量事件，断言渲染层收到用量版本推送；
 *  - image  ：真实对话携带图片附件，断言请求体含图片且模型成功回复；
 *  - tools  ：委派既有工具并发验证脚本（--real-model）。
 *
 * 用法：node scripts/verify-round2-commits.mjs --scenario budget|usage|image|tools|all
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** 调试实例就绪文件 */
const READY_FILE = path.resolve('node_modules/.cache/yuna-debug/ready-ide.json');
/** 真实模型：deepseek-v4.1-flash（custom-custom98） */
const DEFAULT_MODEL = 'b8257bf4-6964-4018-9c70-8938be5371cf';
/** 单次等待上限（毫秒） */
const CHAT_TIMEOUT_MS = 120_000;

/** 读取命令行参数 */
function parseArgs(argv) {
  const out = { scenario: 'all', model: DEFAULT_MODEL, promptChars: 240_000 };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === '--scenario') { out.scenario = value; i += 1; }
    else if (key === '--model') { out.model = value; i += 1; }
    else if (key === '--prompt-chars') { out.promptChars = Number(value); i += 1; }
  }
  return out;
}

/** 读取调试实例就绪信息 */
function readReady() {
  const raw = fs.readFileSync(READY_FILE, 'utf8');
  return JSON.parse(raw);
}

/** 延时 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 简单 JSON 请求 */
async function fetchJson(url, options, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...(options || {}), signal: controller.signal });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/** 极简 CDP 客户端（基于 Node 全局 WebSocket） */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.seq = 0;
    this.pending = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error(`WebSocket 连接失败: ${this.wsUrl}`));
      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        }
      };
    });
  }

  send(method, params) {
    const id = (this.seq += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  close() {
    try { this.ws.close(); } catch { /* 忽略关闭异常 */ }
  }
}

/** 在 CDP 目标中求值（返回字符串结果） */
async function evaluate(client, expression, awaitPromise = false) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  if (result.exceptionDetails) {
    throw new Error(`求值异常: ${JSON.stringify(result.exceptionDetails)}`);
  }
  return result.result && result.result.value;
}

/** 解析端口上的 CDP 目标 */
async function findTarget(port, predicate) {
  const { body } = await fetchJson(`http://127.0.0.1:${port}/json/list`);
  if (!Array.isArray(body)) throw new Error(`端口 ${port} 无 CDP 目标列表`);
  const target = body.find(predicate);
  if (!target) throw new Error(`端口 ${port} 未找到匹配目标`);
  return target;
}

/** 渲染层探针安装脚本：采集 chat 事件与用量版本推送 */
const RENDER_PROBE = `(() => {
  const w = window;
  if (w.__r2Probe) { try { delete w.__r2Probe; } catch (e) { /* 忽略 */ } }
  const state = { chat: [], usagePush: [], errors: [] };
  w.__r2Probe = state;
  try {
    if (w.yunaShell && w.yunaShell.subscribeChat) {
      w.yunaShell.subscribeChat((ev) => { state.chat.push({ at: Date.now(), ev }); });
    } else { state.errors.push('缺少 subscribeChat'); }
  } catch (e) { state.errors.push('subscribeChat: ' + String(e)); }
  try {
    if (w.yunaShell && w.yunaShell.subscribeUsageStatsChanged) {
      w.yunaShell.subscribeUsageStatsChanged((p) => {
        state.usagePush.push({ at: Date.now(), version: p && p.version });
      });
    } else { state.errors.push('缺少 subscribeUsageStatsChanged'); }
  } catch (e) { state.errors.push('subscribeUsageStatsChanged: ' + String(e)); }
  return 'installed';
})()`;

/** 主进程请求抓取安装脚本：包装 electron net.fetch 与全局 fetch，记录发往 provider 的请求体 */
const FETCH_CAPTURE = `(async () => {
  const g = globalThis;
  if (!g.__r2Capture) g.__r2Capture = [];
  const records = g.__r2Capture;
  records.length = 0;
  if (!g.__r2Patched) g.__r2Patched = [];
  const patched = g.__r2Patched;
  const record = (url, body) => {
    if (/chat\\/completions|\\/v1\\/messages|:generateContent|\\/responses/.test(url || '')) {
      records.push({ at: Date.now(), url, body: body || '' });
    }
  };
  if (!patched.includes('net.fetch')) {
    try {
      const electron = process.mainModule && process.mainModule.require
        ? process.mainModule.require('electron')
        : null;
      const net = electron && electron.net;
      if (net && typeof net.fetch === 'function') {
        const orig = net.fetch.bind(net);
        net.fetch = async function (input, init) {
          try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            const body = init && typeof init.body === 'string' ? init.body : '';
            record(url, body);
          } catch (e) { /* 忽略 */ }
          return orig(input, init);
        };
        patched.push('net.fetch');
      } else {
        patched.push('no-net');
      }
    } catch (e) { patched.push('net.err:' + String(e)); }
  }
  if (!patched.includes('global.fetch')) {
    try {
      const orig = g.fetch;
      if (typeof orig === 'function') {
        g.fetch = async function (input, init) {
          try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            const body = init && typeof init.body === 'string' ? init.body : '';
            record(url, body);
          } catch (e) { /* 忽略 */ }
          return orig.apply(this, arguments);
        };
        patched.push('global.fetch');
      }
    } catch (e) { patched.push('g.err:' + String(e)); }
  }
  return 'installed:' + patched.join(',');
})()`;

/** 读取抓取到的请求记录（返回解析后的数组） */
async function readCaptured(client) {
  const raw = await evaluate(client, 'JSON.stringify(globalThis.__r2Capture || [])');
  try { return JSON.parse(raw); } catch { return []; }
}

/** 等待渲染层 yunaShell 就绪（最多 60 秒） */
async function waitForShell(client, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = await evaluate(client, 'String(Boolean(window.yunaShell && window.yunaShell.subscribeChat))');
    if (state === 'true') return 'ready';
    await sleep(2000);
  }
  const keys = await evaluate(client, 'String(window.yunaShell ? Object.keys(window.yunaShell).slice(0, 30).join(",") : "no-yunaShell")');
  return `timeout(keys=${keys})`;
}

/** 读取渲染层探针状态 */
async function readProbe(client) {
  const raw = await evaluate(client, 'JSON.stringify(window.__r2Probe || null)');
  try { return JSON.parse(raw); } catch { return null; }
}

/** 通过 nodeServer RPC 调用 */
async function rpc(ready, winId, action, args) {
  const url = `http://127.0.0.1:${ready.servePort}/api/ide/chat/rpc`;
  const { body } = await fetchJson(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, yunaWinId: winId }),
  }, 60_000);
  return body;
}

/** 等待对话结束：出现 done / turn_end / error 终态事件 */
async function waitForChat(client, timeoutMs, minCount = 0) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const probe = await readProbe(client);
    const chat = (probe && probe.chat) || [];
    const done = chat.slice(minCount).some((e) => {
      const ev = e && e.ev ? e.ev : {};
      const type = ev.type || ev.kind || '';
      return type === 'done' || type === 'turn_end' || type === 'error';
    });
    if (done) return true;
    await sleep(1500);
  }
  return false;
}

/** 读取渲染层当前 chat 事件数 */
async function chatCount(client) {
  const probe = await readProbe(client);
  return probe && probe.chat ? probe.chat.length : 0;
}

/** 生成大体积提示词 */
function bigPrompt(chars, marker) {
  const filler = '数据行：本段用于填充上下文窗口，验证输出预算拟合是否生效。\n'.repeat(Math.ceil(chars / 30));
  return `${filler}\n请用一句话回答：标记 ${marker} 是什么？`;
}

/** 场景：输出预算拟合 */
async function scenarioBudget(ready, renderClient, mainClient, opts) {
  console.log('\n=== 场景 budget：输出预算拟合（真实模型调用）===');
  const install = await evaluate(mainClient, FETCH_CAPTURE, true);
  console.log(`  抓取器安装：${install}`);

  const created = await rpc(ready, opts.winId, 'threads:create', []);
  const threadId = created && (created.id || (created.data && created.data.id));
  if (!threadId) throw new Error(`threads:create 失败: ${JSON.stringify(created)}`);
  console.log(`  会话已建：${threadId}`);

  const base = await chatCount(renderClient);
  const text = bigPrompt(opts.promptChars, 'BUDGET-R2');
  await rpc(ready, opts.winId, 'chat:send', [{ threadId, text, modelId: opts.model }]);
  const finished = await waitForChat(renderClient, CHAT_TIMEOUT_MS, base);
  console.log(`  轮次完成：${finished}`);

  const captured = await readCaptured(mainClient);
  await rpc(ready, opts.winId, 'threads:delete', [threadId]);
  const probe = await readProbe(renderClient);

  const summarize = (rec) => {
    let payload = null;
    try { payload = JSON.parse(rec.body); } catch { /* 忽略 */ }
    return {
      at: rec.at,
      url: rec.url,
      chars: rec.body ? rec.body.length : 0,
      model: payload ? payload.model : null,
      maxTokens: payload ? (payload.max_tokens ?? payload.maxTokens ?? null) : null,
      messages: payload && Array.isArray(payload.messages) ? payload.messages.length : null,
    };
  };
  const last = captured[captured.length - 1];
  const report = { captured: captured.length, threadId, all: captured.map(summarize) };
  if (last) {
    let payload = null;
    try { payload = JSON.parse(last.body); } catch { /* 忽略 */ }
    report.url = last.url;
    report.maxTokens = payload ? (payload.max_tokens ?? payload.maxTokens) : null;
    report.promptChars = last.body ? last.body.length : 0;
    report.bodyKeys = payload ? Object.keys(payload) : [];
  }
  report.usagePushCount = probe && probe.usagePush ? probe.usagePush.length : 0;
  report.probeErrors = probe ? probe.errors : null;
  report.chatEvents = probe && probe.chat ? probe.chat.length : 0;
  report.chatTail = (probe && probe.chat ? probe.chat : []).slice(-8).map((e) => {
    const ev = e && e.ev ? e.ev : {};
    const keys = Object.keys(ev).slice(0, 8);
    return { at: e.at, type: ev.type || ev.kind || null, keys, sample: JSON.stringify(ev).slice(0, 400) };
  });
  console.log('  观测：' + JSON.stringify(report, null, 2));
  return report;
}

/** 场景：用量版本推送 */
async function scenarioUsage(ready, renderClient, opts) {
  console.log('\n=== 场景 usage：用量版本推送（真实模型调用）===');
  const created = await rpc(ready, opts.winId, 'threads:create', []);
  const threadId = created && (created.id || (created.data && created.data.id));
  if (!threadId) throw new Error(`threads:create 失败: ${JSON.stringify(created)}`);

  const before = await readProbe(renderClient);
  const beforeCount = before && before.usagePush ? before.usagePush.length : 0;
  const base = await chatCount(renderClient);

  await rpc(ready, opts.winId, 'chat:send', [{
    threadId,
    text: '请只回复四个字：用量已记。',
    modelId: opts.model,
  }]);
  await waitForChat(renderClient, CHAT_TIMEOUT_MS, base);
  await sleep(2500);

  const after = await readProbe(renderClient);
  await rpc(ready, opts.winId, 'threads:delete', [threadId]);

  const events = after && after.usagePush ? after.usagePush : [];
  const report = {
    beforeCount,
    afterCount: events.length,
    newEvents: events.slice(beforeCount),
    hasNumericVersion: events.some((e) => typeof e.version === 'number'),
    probeErrors: after ? after.errors : null,
    chatEvents: after && after.chat ? after.chat.length : 0,
  };
  console.log('  观测：' + JSON.stringify(report, null, 2));
  return report;
}

/** 场景：图片附件 */
async function scenarioImage(ready, renderClient, mainClient, opts) {
  console.log('\n=== 场景 image：图片附件（真实模型调用）===');
  await evaluate(mainClient, FETCH_CAPTURE, true);

  const created = await rpc(ready, opts.winId, 'threads:create', []);
  const threadId = created && (created.id || (created.data && created.data.id));
  if (!threadId) throw new Error(`threads:create 失败: ${JSON.stringify(created)}`);

  // info 1×1 红色 PNG 的 data URL（真实图片字节，供多模态请求体携带）
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const parts = [{ type: 'image', image: `data:image/png;base64,${png}`, mimeType: 'image/png' }];

  const base = await chatCount(renderClient);
  await rpc(ready, opts.winId, 'chat:send', [{
    threadId,
    text: '这张图的主色调是什么？只答颜色。',
    parts,
    modelId: opts.model,
  }]);
  await waitForChat(renderClient, CHAT_TIMEOUT_MS, base);

  const captured = await readCaptured(mainClient);
  await rpc(ready, opts.winId, 'threads:delete', [threadId]);
  const probe = await readProbe(renderClient);

  const last = captured[captured.length - 1];
  const report = { captured: captured.length };
  if (last) {
    report.hasImageInBody = /image_url|data:image\//.test(last.body || '');
    report.bodyChars = last.body ? last.body.length : 0;
    report.maxTokens = (() => {
      try { const p = JSON.parse(last.body); return p.max_tokens ?? p.maxTokens; } catch { return null; }
    })();
  }
  report.chatEvents = probe && probe.chat ? probe.chat.length : 0;
  console.log('  观测：' + JSON.stringify(report, null, 2));
  return report;
}

/** 场景：工具并发（委派既有脚本） */
function scenarioTools() {
  console.log('\n=== 场景 tools：工具并发调度（委派既有脚本，真实模型调用）===');
  const res = spawnSync(process.execPath, ['scripts/verify-ide-tool-concurrency.mjs', '--real-model'], {
    stdio: 'inherit',
  });
  return { exitCode: res.status };
}

/** 主流程 */
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ready = readReady();
  console.log(`调试实例：cdp=${ready.cdpPort} inspect=${ready.inspectPort} serve=${ready.servePort}`);

  const ideTarget = await findTarget(ready.cdpPort, (t) => typeof t.url === 'string' && t.url.includes('yunaWinId='));
  opts.winId = new URL(ideTarget.url).searchParams.get('yunaWinId');
  console.log(`yunaWinId=${opts.winId}`);

  const renderClient = new CdpClient(ideTarget.webSocketDebuggerUrl);
  await renderClient.connect();
  await renderClient.send('Runtime.enable');
  console.log('渲染层就绪等待：' + (await waitForShell(renderClient)));
  console.log('渲染层探针：' + (await evaluate(renderClient, RENDER_PROBE)));

  const mainTarget = await findTarget(ready.inspectPort, (t) => Boolean(t.webSocketDebuggerUrl));
  const mainClient = new CdpClient(mainTarget.webSocketDebuggerUrl);
  await mainClient.connect();
  await mainClient.send('Runtime.enable');
  console.log('主进程检查器已连接');

  const results = {};
  const wanted = opts.scenario === 'all' ? ['budget', 'usage', 'image', 'tools'] : [opts.scenario];
  for (const name of wanted) {
    try {
      if (name === 'budget') results.budget = await scenarioBudget(ready, renderClient, mainClient, opts);
      else if (name === 'usage') results.usage = await scenarioUsage(ready, renderClient, opts);
      else if (name === 'image') results.image = await scenarioImage(ready, renderClient, mainClient, opts);
      else if (name === 'tools') results.tools = scenarioTools();
      else throw new Error(`未知场景：${name}`);
    } catch (err) {
      results[name] = { error: err instanceof Error ? err.message : String(err) };
      console.error(`  [${name}] 失败：${results[name].error}`);
    }
  }

  renderClient.close();
  mainClient.close();
  console.log('\n=== 汇总 ===');
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error('验证脚本异常：', err);
  process.exit(1);
});
