// 验证收尾：把 IDE 窗口从验证 URL 还原为原始 URL（移除 extHostNode / extHostStage1 / surface 注入参数）
const CDP_PORT = 9223;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
	const resp = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(8000) });
	return await resp.json();
}

async function attach(target) {
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.onopen = res;
		ws.onerror = rej;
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
	const call = (method, params = {}) =>
		new Promise((res, rej) => {
			const id = ++seq;
			pending.set(id, { res, rej });
			ws.send(JSON.stringify({ id, method, params }));
		});
	return { ws, call };
}

const targets = await listTargets();
const page = targets.find((t) => t.type === 'page' && /ide\.html/.test(t.url ?? ''));
if (!page) {
	console.log('未找到 IDE 页面，无需还原');
	process.exit(0);
}

const client = await attach(page);
const current = await client
	.call('Runtime.evaluate', { expression: 'location.href', returnByValue: true })
	.then((r) => r.result?.value ?? '');
const restored = String(current)
	.replace(/[?&]extHostStage1=1/, '')
	.replace(/[?&]extHostNode=1/, '')
	.replace(/[?&]surface=editor/, '');
console.log('[restore] 当前 :', current);
console.log('[restore] 还原 :', restored);
if (restored !== current) {
	await client
		.call('Runtime.evaluate', { expression: `location.href = ${JSON.stringify(restored)}; true`, returnByValue: true })
		.catch(() => undefined);
	console.log('[restore] 已导航还原，等待 60s 让窗口恢复普通编辑器布局');
	await sleep(60000);
} else {
	console.log('[restore] URL 无 spike 参数，无需还原');
}
try {
	client.ws.close();
} catch {
	// 忽略
}
await sleep(300);
