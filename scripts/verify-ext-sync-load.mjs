// CDP 验证：真实同步进注册表的 VS Code 扩展是否被扩展宿主正常加载
//
// 前置：调试实例（9223）以真实 home 启动，注册表已由「从 VS Code 同步」写入真实条目。
//
// 证据链：
//  1) 重载编辑器窗口（surface=editor）→ 捕获渲染进程控制台里宿主引导日志
//     「[ext-host] 已注册扩展 N 个，失败 M 个，跳过超大 K 个」→ N 即宿主真实注册数
//  2) 重载与加载全程渲染线程可响应（eval 不超时，未冻结）
//  3) 扩展面板「已安装」列表条数 > 0 且无「已崩溃停用」徽标
//  4) 落一张编辑器窗口截图
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
/** 渲染线程冻结计数（eval 超时次数） */
let evalTimeouts = 0;
/** 重载后捕获的渲染进程控制台文本 */
const consoleLines = [];

const check = (name, pass, detail) => {
	results.push({ name, pass, detail });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + String(detail).slice(0, 500) : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 列出 CDP 上的 IDE 页面 target */
async function listIdePages() {
	const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(8000) })).json();
	return list.filter((t) => t.type === 'page' && String(t.url || '').includes('ide.html'));
}

/** 连接页面并返回带超时的 CDP 客户端（超时计为冻结） */
async function attach(target) {
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.onopen = res;
		ws.onerror = () => rej(new Error('ws-error'));
	});
	let seq = 0;
	const pending = new Map();
	ws.onmessage = (ev) => {
		const m = JSON.parse(ev.data);
		const p = pending.get(m.id);
		if (!p) return;
		pending.delete(m.id);
		if (m.error) p.rej(new Error(m.error.message));
		else p.res(m.result);
	};
	const raw = (method, params = {}) =>
		new Promise((res, rej) => {
			const id = ++seq;
			pending.set(id, { res, rej });
			ws.send(JSON.stringify({ id, method, params }));
		});
	const call = (method, params = {}, timeout = 20000) =>
		Promise.race([raw(method, params), sleep(timeout).then(() => Promise.reject(new Error(`timeout:${method}`)))]);
	const evalJs = async (expression, timeout = 20000) => {
		try {
			const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeout);
			if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 异常');
			return r.result?.value;
		} catch (error) {
			if (String(error.message).startsWith('timeout:')) {
				evalTimeouts += 1;
			}
			throw error;
		}
	};
	/** 订阅渲染进程控制台（宿主引导日志走 console.log） */
	const onEvent = (handler) => {
		ws.addEventListener('message', (ev) => {
			try {
				handler(JSON.parse(ev.data));
			} catch {
				// 忽略非 JSON 帧
			}
		});
	};
	return { ws, call, evalJs, onEvent };
}

/** 读取扩展面板已安装列表状态 */
async function readPane(evalJs) {
	// 打开扩展视图（活动栏 title/aria-label = 扩展）
	await evalJs(`(() => {
    const hit = Array.from(document.querySelectorAll('.ref-editor-activity-bar button'))
      .find((b) => ((b.getAttribute('title') || b.getAttribute('aria-label') || '').trim() === '扩展'));
    if (hit) hit.click();
    return true;
  })()`).catch(() => undefined);
	for (let i = 0; i < 40; i += 1) {
		await sleep(500);
		const ready = await evalJs(`!!document.querySelector('.ref-extensions-pane')`).catch(() => false);
		if (ready) break;
	}
	// 等已安装列表渲染（首次经 nodeServer 拉注册表 + 逐条读数）
	for (let i = 0; i < 60; i += 1) {
		const count = await evalJs(`document.querySelectorAll('.ref-extensions-pane .ref-extensions-row').length`).catch(() => 0);
		if (count > 0) break;
		await sleep(1000);
	}
	return evalJs(`(() => {
    const pane = document.querySelector('.ref-extensions-pane');
    if (!pane) return { found: false };
    const rows = Array.from(pane.querySelectorAll('.ref-extensions-row'));
    const crashed = rows.filter((el) => el.querySelector('.ref-extensions-badge.is-danger')).length;
    const disabled = rows.filter((el) => el.classList.contains('is-disabled')).length;
    const ids = rows.map((el) => el.getAttribute('data-ext-id')).filter(Boolean);
    const note = pane.querySelector('[data-testid="extensions-sync-note"]');
    return {
      found: true,
      count: rows.length,
      crashed,
      disabled,
      ids: ids.slice(0, 8),
      note: note && note.getClientRects().length > 0 ? (note.innerText || '').trim() : '',
      empty: !!pane.querySelector('.ref-extensions-empty'),
      loading: !!pane.querySelector('.ref-extensions-loading'),
    };
  })()`);
}

async function main() {
	const pages = await listIdePages();
	const editorPage = pages.find((p) => new URL(p.url).searchParams.get('surface') === 'editor');
	if (!editorPage) throw new Error('未找到 surface=editor 页面 target');
	check('编辑器窗口 target 存在', true, String(editorPage.url).slice(0, 90));

	const editor = await attach(editorPage);
	// 订阅控制台输出（可能以 consoleAPICalled / Log.entryAdded 两种形式到达）
	editor.onEvent((msg) => {
		if (msg.method === 'Runtime.consoleAPICalled') {
			const text = (msg.params.args ?? [])
				.map((a) => (a.value !== undefined ? a.value : a.description ?? ''))
				.join(' ');
			if (text) consoleLines.push(text);
		} else if (msg.method === 'Log.entryAdded') {
			const text = msg.params?.entry?.text ?? '';
			if (text) consoleLines.push(text);
		}
	});
	try {
		await editor.call('Runtime.enable');
		await editor.call('Log.enable');
		await editor.call('Page.enable');

		// 重载编辑器窗口：以干净会话重跑宿主引导，注册表内 67 条真实条目在此被加载
		await editor.call('Page.reload', { ignoreCache: false });
		check('已触发编辑器窗口重载', true, 'Page.reload');

		// 等编辑器壳重新挂载（重载后首屏较慢）
		let mounted = false;
		for (let i = 0; i < 180 && !mounted; i += 1) {
			try {
				mounted = (await editor.evalJs(`!!document.querySelector('.ref-editor-activity-bar')`)) === true;
			} catch {
				// 加载中，忽略
			}
			if (!mounted) await sleep(2000);
		}
		check('编辑器壳重载后已挂载', mounted === true, '');

		// 轮询宿主引导日志，直到出现总结行或超时（给 8 分钟，真实扩展逐个读文件较慢）
		const started = Date.now();
		let registerLog = '';
		while (Date.now() - started < 480000) {
			registerLog = consoleLines.find((l) => l.includes('[ext-host] 已注册扩展')) ?? '';
			if (registerLog) break;
			await sleep(2000);
		}
		const elapsed = Math.round((Date.now() - started) / 1000);
		check('宿主引导总结日志已出现', registerLog.length > 0, registerLog || `等待 ${elapsed}s 未见（已捕获 ${consoleLines.length} 行控制台）`);

		const stat = /已注册扩展 (\d+) 个，失败 (\d+) 个，跳过超大 (\d+) 个/.exec(registerLog);
		const registered = stat ? Number(stat[1]) : -1;
		const failed = stat ? Number(stat[2]) : -1;
		const skippedOver = stat ? Number(stat[3]) : -1;
		check('宿主注册数为正（扩展真的被加载）', registered > 0, `registered=${registered}`);
		check('宿主注册无失败', failed === 0, `failed=${failed}`);
		check('超大跳过数（登记为记录项）', true, `skippedOverLimit=${skippedOver}`);

		// 宿主引导日志里的失败明细（若有）原样回报，便于定位
		const failureLines = consoleLines.filter((l) => l.includes('[ext-host]') && /失败|异常|Error/.test(l) && !l.includes('已注册扩展'));
		check('宿主侧无失败明细日志', failureLines.length === 0, failureLines.slice(0, 5).join(' || ') || '(无)');

		// 面板读数
		const pane = await readPane(editor.evalJs);
		check('扩展面板已渲染', pane?.found === true, '');
		check('已安装列表有条目（非空态）', (pane?.count ?? 0) > 0 && !pane?.empty, JSON.stringify({ count: pane?.count, empty: pane?.empty, loading: pane?.loading }));
		check('列表无「已崩溃停用」徽标', (pane?.crashed ?? 1) === 0, `crashed=${pane?.crashed}, disabled=${pane?.disabled}`);
		check('面板条数 >= 宿主注册数', (pane?.count ?? 0) >= Math.max(registered, 0), `rows=${pane?.count} vs registered=${registered}`);
		check('面板首条 id 形如 publisher.name', (pane?.ids ?? []).every((id) => String(id).includes('.')), JSON.stringify(pane?.ids ?? []));

		check('重载+加载全程渲染线程可响应（未冻结）', evalTimeouts === 0, `eval 超时 ${evalTimeouts} 次`);

		const shot = await editor.call('Page.captureScreenshot', { format: 'png' });
		await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
		const file = 'node_modules/.cache/yuna-verify/ext-sync-load.png';
		await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
		check('截图已保存', true, file);
	} finally {
		editor.ws.close();
	}

	const failedChecks = results.filter((r) => !r.pass);
	console.log(`\nTOTAL=${results.length} PASSED=${results.length - failedChecks.length} FAILED=${failedChecks.length}`);
	process.exit(failedChecks.length ? 1 : 0);
}

main().catch((e) => {
	console.error('ERROR', e.message);
	process.exit(2);
});
