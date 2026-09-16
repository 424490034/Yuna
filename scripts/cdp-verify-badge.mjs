// info CDP 验证：listRecents workspaceFiles/refsByPath + openPath 自动路由 + addReference mainPath
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const CDP_PORT = 9223;

async function readServePort() {
  try {
    const ready = JSON.parse(await fs.readFile('node_modules/.cache/yuna-debug/ready-ide.json', 'utf-8'));
    return ready.servePort;
  } catch {
    for (let p = 13114; p < 13130; p += 1) {
      try {
        const r = await fetch(`http://127.0.0.1:${p}/api/ide/workspace/rpc`, { method: 'POST', body: '{"action":"workspace:get","args":[]}' });
        if (r.ok) return p;
      } catch { /* 下一端口 */ }
    }
    throw new Error('port not found');
  }
}

async function pageFetch(wsUrl, url, body) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const expr = `fetch('${url}', {method:'POST',headers:{'Content-Type':'application/json'},body:${JSON.stringify(JSON.stringify(body))}}).then(r=>r.json())`;
  const result = await new Promise((resolve, reject) => {
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id === 1) msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  return result.result.value;
}

const results = [];
const check = (name, cond) => { results.push({ name, pass: cond }); return cond; };

async function main() {
  // info CDP targets 重试（页面加载早期 /json 可能暂时不可达）
  let target = null;
  for (let i = 0; i < 10; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json`);
      target = (await res.json()).find((t) => t.type === 'page' && (t.url || '').includes('ide.html'));
      if (target) break;
    } catch { /* 重试 */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (!target) throw new Error('IDE page not found');
  const servePort = await readServePort();
  const origin = `http://127.0.0.1:${servePort}`;
  const rpc = (url, body) => pageFetch(target.webSocketDebuggerUrl, origin + '/api' + url, body);
  const W = '/ide/workspace/rpc';

  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-badge-cdp-'));
  const mainRoot = path.join(base, 'main-proj');
  const refRoot = path.join(base, 'ref-proj');
  await fs.mkdir(mainRoot, { recursive: true });
  await fs.mkdir(refRoot, { recursive: true });
  await fs.writeFile(path.join(mainRoot, 'a.txt'), 'x\n');

  // info 历史主项目（不挂载为当前工作区）
  const histRoot = path.join(base, 'hist-proj');
  const histRef = path.join(base, 'hist-ref');
  await fs.mkdir(histRoot, { recursive: true });
  await fs.mkdir(histRef, { recursive: true });

  try {
    // info 前置清理 + 挂载主项目 + 加参考
    await rpc(W, { action: 'workspace:openPath', args: [mainRoot] });
    const add = await rpc(W, { action: 'workspace:addReference', args: [refRoot] });
    check('addReference 当前 root ok', add.ok === true);

    // info R3: addReference mainPath（历史主项目）
    const addHist = await rpc(W, { action: 'workspace:addReference', args: [histRef, histRoot] });
    check('addReference mainPath(历史主项目) ok', addHist.ok === true);

    // info R2: 保存组合 → openPath 自动路由验证
    const unt = await rpc(W, { action: 'workspace:createUntitled', args: [[mainRoot, refRoot]] });
    check('createUntitled ok', unt.ok === true);
    const saved = await rpc(W, { action: 'workspace:saveUntitled', args: [path.join(base, 'combo.yuna-workspace')] });
    check('saveUntitled ok', saved.ok === true);
    const wsFile = saved.configPath;

    // info R1: listRecents 新字段
    const rec = await rpc(W, { action: 'workspace:listRecents', args: [] });
    const wsFiles = (rec.workspaceFiles ?? []).map((p) => p.replace(/\\/g, '/').toLowerCase());
    check(`listRecents.workspaceFiles 含 ${path.basename(wsFile)}`, wsFiles.includes(wsFile.replace(/\\/g, '/').toLowerCase()));
    const mainKey = mainRoot.replace(/\\/g, '/').toLowerCase();
    check('listRecents.refsByPath 含当前主项目记忆', ((rec.refsByPath ?? {})[mainKey] ?? []).some((p) => p.replace(/\\/g, '/').toLowerCase() === refRoot.replace(/\\/g, '/').toLowerCase()));
    const histKey = histRoot.replace(/\\/g, '/').toLowerCase();
    check('listRecents.refsByPath 含历史主项目记忆', ((rec.refsByPath ?? {})[histKey] ?? []).some((p) => p.replace(/\\/g, '/').toLowerCase() === histRef.replace(/\\/g, '/').toLowerCase()));

    // info R2: 关闭工作区后 openPath 打开 workspace 文件（自动路由）
    await rpc(W, { action: 'workspace:closeFolder', args: [] });
    const reopen = await rpc(W, { action: 'workspace:openPath', args: [wsFile] });
    check('openPath(.yuna-workspace) 自动路由 ok + root=主项目', reopen.ok === true && reopen.root && reopen.root.toLowerCase().replace(/\\/g, '/').includes('main-proj'));
    const get = await rpc(W, { action: 'workspace:get', args: [] });
    check('组合恢复 folders=2（主+参考）', (get.folders ?? []).length === 2);

    // info 清理：移除参考、关工作区
    const folders = (get.folders ?? []);
    for (const f of folders.filter((x) => x.kind === 'reference')) {
      await rpc(W, { action: 'workspace:removeReference', args: [f.rootKey] });
    }
    await rpc(W, { action: 'workspace:closeFolder', args: [] });
  } finally {
    await fs.rm(base, { recursive: true, force: true }).catch(() => {});
  }

  const passed = results.filter((r) => r.pass);
  console.log(`\n===== CDP 验证：${passed.length}/${results.length} PASS =====`);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}`);
  process.exit(results.some((r) => !r.pass) ? 1 : 0);
}

main().catch((e) => { console.error('ERROR:', e.message); process.exit(2); });
