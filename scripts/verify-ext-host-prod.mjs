// 生产打包（file://）下验证 Node 扩展宿主是否可用。
//
// 与 verify-ext-host-node.mjs（dev 态）的区别：
// - 页面协议为 file://，宿主 bundle 位于 app.asar.unpacked，子进程以 `import()` 加载；
// - 主进程不注入 extHostNode 参数，脚本自行导航补上（验证期开关尚未转正）。
//
// 前置：release/build/win-unpacked/yuna.exe 已以独立 userData + CDP 端口启动。
// 用法：node scripts/verify-ext-host-prod.mjs [cdpPort]
import fs from 'node:fs';

const CDP_PORT = Number(process.argv[2] ?? 9224);
const HANDSHAKE_WAIT_MS = 180000;
const results = [];

/** 记录一条检查结果并打印 */
function check(name, pass, detail) {
	results.push({ name, pass, detail });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${detail ?? ''}`);
}

/** 等待毫秒 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 带超时的 JSON 请求 */
async function fetchJson(url, timeoutMs = 8000) {
	const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
	return await res.json();
}

/** 找 IDE 页面 */
async function findPage() {
	try {
		const list = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
		return list.find((t) => t.type === 'page' && /ide\.html/.test(t.url ?? '')) ?? null;
	} catch {
		return null;
	}
}

/** 建 CDP 客户端 */
async function attach(target) {
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		const timer = setTimeout(() => rej(new Error('ws open timeout')), 8000);
		ws.onopen = () => {
			clearTimeout(timer);
			res();
		};
		ws.onerror = () => {
			clearTimeout(timer);
			rej(new Error('ws error'));
		};
	});
	let seq = 0;
	const pending = new Map();
	ws.onmessage = (ev) => {
		const m = JSON.parse(ev.data);
		if (m.method) return;
		const p = pending.get(m.id);
		if (!p) return;
		pending.delete(m.id);
		if (m.error) p.rej(new Error(m.error.message));
		else p.res(m.result);
	};
	const call = (method, params = {}, timeoutMs = 60000) =>
		new Promise((res, rej) => {
			const id = ++seq;
			const timer = setTimeout(() => {
				pending.delete(id);
				rej(new Error(`${method} timeout`));
			}, timeoutMs);
			pending.set(id, {
				res: (v) => {
					clearTimeout(timer);
					res(v);
				},
				rej: (e) => {
					clearTimeout(timer);
					rej(e);
				},
			});
			ws.send(JSON.stringify({ id, method, params }));
		});
	return { ws, call };
}

// 1) 等页面出现
let page = null;
for (let i = 0; i < 30 && !page; i += 1) {
	page = await findPage();
	if (!page) await sleep(3000);
}
if (!page) {
	check('找到 IDE 页面', false, `CDP ${CDP_PORT} 未发现 ide.html 页面`);
	process.exit(1);
}
check('找到 IDE 页面', true, page.url.slice(0, 160));

// 2) 补上 extHostNode 参数（生产主进程不注入该验证期开关）
if (!/extHostNode=1/.test(page.url)) {
	const c = await attach(page);
	const [base, hash] = page.url.split('#');
	const sep = base.includes('?') ? '&' : '?';
	const next = `${base}${sep}extHostNode=1&surface=editor${hash ? `#${hash}` : ''}`;
	await c
		.call('Runtime.evaluate', { expression: `location.href = ${JSON.stringify(next)}; true` }, 20000)
		.catch(() => undefined);
	c.ws.close();
	console.log('[probe] 已导航到 Node 宿主模式');
	await sleep(5000);
}

// 3) 等握手完成
let probe = null;
const deadline = Date.now() + HANDSHAKE_WAIT_MS;
while (Date.now() < deadline) {
	await sleep(8000);
	const p = await findPage();
	if (!p) continue;
	try {
		const c = await attach(p);
		const r = await c.call(
			'Runtime.evaluate',
			{
				expression: `(async () => {
          const probe = window.__yunaExtHostNode ?? null;
          const bridge = Boolean(window.electron?.extHostNode);
          let total = null;
          try {
            const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /@codingame_monaco-vscode-api\\.js/.test(n));
            if (url) { const api = await import(url); const svc = await api.getService(api.IExtensionService); total = Object.keys(svc.getExtensionsStatus()).length; }
          } catch {}
          return { bridge, probe, total };
        })()`,
				awaitPromise: true,
				returnByValue: true,
			},
			30000
		);
		c.ws.close();
		probe = r.result?.value ?? null;
		console.log(`[probe] ${JSON.stringify(probe)}`);
		if (probe?.probe?.handshaked) break;
	} catch {
		// info 继续等
	}
}

// 4) 判定
check('preload 暴露 extHostNode 通道', Boolean(probe?.bridge), String(probe?.bridge));
check('渲染层已注入 Node 进程宿主', Boolean(probe?.probe?.injected), JSON.stringify(probe?.probe));
check('宿主协议已建链（linked）', Boolean(probe?.probe?.linked), String(probe?.probe?.linked));
check('宿主已完成握手（handshaked）', Boolean(probe?.probe?.handshaked), String(probe?.probe?.handshaked));
check('扩展已注册进宿主', typeof probe?.total === 'number' && probe.total > 0, String(probe?.total));

const passed = results.filter((r) => r.pass).length;
console.log(`\nTOTAL=${results.length} PASSED=${passed}`);
try {
	fs.writeFileSync(
		'node_modules/.cache/ext-host-prod-verify.json',
		JSON.stringify({ total: results.length, passed, results }, null, 2)
	);
} catch {
	// info 落盘失败不影响退出码
}
await sleep(300);
process.exit(passed === results.length ? 0 : 1);
