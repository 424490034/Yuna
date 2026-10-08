// CDP 验证：真实同步 VS Code 扩展（清空注册表后全量复制）+ 两阶段进度 + 渲染线程不卡死
//
// 断言：
// 1) 设置页出现「正在复制 x/y」进度（主进程逐条广播）
// 2) 同步结论渲染，且期间渲染线程始终可响应（eval 不超时 ⇒ 不再冻结）
// 3) 进入编辑器布局后出现「正在加载 x/y」进度（宿主分批注册），且编辑器窗口全程可响应
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** eval 超时次数（>0 即说明该窗口渲染线程被占死） */
let evalTimeouts = 0;

const check = (name, pass, detail) => {
	results.push({ name, pass, detail });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + String(detail).slice(0, 400) : ''}`);
};

/** 列出 IDE 页面 target */
async function listPages() {
	const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(8000) })).json();
	return list.filter((t) => t.type === 'page' && String(t.url || '').includes('ide.html'));
}

/** 连接页面并返回带超时的 eval */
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
	const call = (method, params = {}, timeout = 15000) =>
		Promise.race([
			raw(method, params),
			sleep(timeout).then(() => Promise.reject(new Error(`timeout:${method}`))),
		]);
	/** 求值；超时计数（判定渲染线程是否卡死） */
	const evalJs = async (expression, timeout = 15000) => {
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
	return { ws, call, evalJs };
}

async function main() {
	let pages = await listPages();
	const agentTarget = pages.find((p) => new URL(p.url).searchParams.get('surface') !== 'editor') ?? pages[0];
	if (!agentTarget) throw new Error('未找到 agent 窗口 target');
	const agent = await attach(agentTarget);
	/** 观察到的进度文案样本 */
	const progressSamples = { import: null, register: null };
	try {
		// 1. 等挂载
		let mounted = false;
		for (let i = 0; i < 90 && !mounted; i += 1) {
			try {
				mounted = (await agent.evalJs(`!!document.querySelector('.ref-settings-btn')`)) === true;
			} catch {
				// 忽略：仍在加载
			}
			if (!mounted) await sleep(2000);
		}
		check('agent 窗口应用已挂载', mounted === true, '');
		if (!mounted) throw new Error('未挂载');

		// 2. 打开设置（已打开时不再点击，否则会切换关闭）
		const backdropVisible = () =>
			agent.evalJs(`(() => {
        const b = document.querySelector('.ref-settings-backdrop');
        return !!b && getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0;
      })()`);
		if (!(await backdropVisible())) {
			await agent.evalJs(`(() => { const b = document.querySelector('.ref-settings-btn'); if (b) b.click(); return true; })()`);
		}
		for (let i = 0; i < 40; i += 1) {
			await sleep(300);
			if (await backdropVisible()) break;
		}
		check('设置页已打开', (await backdropVisible()) === true, '');

		// 3. 等导航渲染后切到「语言服务器」（点击后校验 active 状态，必要时重试）
		let navReady = false;
		for (let i = 0; i < 60 && !navReady; i += 1) {
			await sleep(500);
			navReady = (await agent.evalJs(`document.querySelectorAll('button.ref-settings-nav-row').length > 3`)) === true;
		}
		check('设置导航已渲染', navReady === true, '');
		let navSwitched = false;
		for (let attempt = 0; attempt < 6 && !navSwitched; attempt += 1) {
			await agent.evalJs(`(() => {
        const hit = Array.from(document.querySelectorAll('button.ref-settings-nav-row')).find((b) => (b.innerText || '').trim() === '语言服务器');
        if (hit) hit.click();
        return true;
      })()`);
			for (let i = 0; i < 10 && !navSwitched; i += 1) {
				await sleep(600);
				navSwitched = (await agent.evalJs(`Array.from(document.querySelectorAll('button.ref-settings-nav-row')).some((b) => (b.className || '').includes('active') && (b.innerText || '').trim() === '语言服务器')`)) === true;
			}
		}
		check('已切到「语言服务器」分类', navSwitched === true, '');

		// 3. 等扩展卡片渲染（该面板为懒加载 chunk，dev 首次编译较慢）
		let cardVisible = false;
		for (let i = 0; i < 120 && !cardVisible; i += 1) {
			await sleep(1500);
			cardVisible = (await agent.evalJs(`(() => {
        const el = document.querySelector('[data-testid="settings-extensions-card"]');
        return !!el && el.getClientRects().length > 0;
      })()`)) === true;
		}
		check('扩展设置卡片可见', cardVisible === true, '');
		if (!cardVisible) throw new Error('扩展卡片不可见');

		// 3. 点「从 VS Code 同步」（真实复制全部候选）
		const clicked = await agent.evalJs(`(() => {
      const card = document.querySelector('[data-testid="settings-extensions-card"]');
      const hit = card && Array.from(card.querySelectorAll('button')).find((b) => (b.innerText || '').trim() === '从 VS Code 同步');
      if (!hit) return false;
      hit.click();
      return true;
    })()`);
		check('点击「从 VS Code 同步」', clicked === true, '');

		// 4. 轮询：抓复制进度 + 持续探活（每轮都 eval，超时即卡死）
		const started = Date.now();
		let summary = '';
		let aliveProbes = 0;
		while (Date.now() - started < 600000) {
			await sleep(2000);
			try {
				const state = await agent.evalJs(`(() => {
          const label = document.querySelector('[data-testid="settings-extensions-sync-progress-label"]');
          const summaryEl = document.querySelector('[data-testid="settings-extensions-sync-result"]');
          return {
            progress: label && label.getClientRects().length > 0 ? (label.innerText || '').trim() : '',
            summary: summaryEl && summaryEl.getClientRects().length > 0 ? (summaryEl.innerText || '').trim() : '',
            ticks: performance.now(),
          };
        })()`);
				aliveProbes += 1;
				if (state.progress) {
					progressSamples.import = state.progress;
				}
				summary = state.summary;
				if (summary) break;
			} catch (error) {
				// eval 超时：记录但继续观察（可能是复制期间主进程繁忙，不应长期）
				console.log(`[probe] ${error.message}`);
			}
		}
		const elapsed = Math.round((Date.now() - started) / 1000);
		check('观察到复制进度（正在复制 x/y · 扩展）', typeof progressSamples.import === 'string' && /正在复制/.test(progressSamples.import), progressSamples.import ?? '(未捕获)');
		check('同步结论已渲染', summary.length > 0, `${summary} (${elapsed}s)`);
		check('同步期间渲染线程持续可响应', evalTimeouts === 0, `探活 ${aliveProbes} 次 / eval 超时 ${evalTimeouts} 次`);

		// 5. 同步后仍可交互（点一下「选择目录同步」按钮的元素可见性探测）
		const stillInteractive = await agent.evalJs(`(() => {
      const card = document.querySelector('[data-testid="settings-extensions-card"]');
      return !!card && card.getClientRects().length > 0;
    })()`);
		check('同步结束后设置页仍可渲染（未冻结）', stillInteractive === true, '');

		const shot = await agent.call('Page.captureScreenshot', { format: 'png' });
		await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
		await fs.writeFile('node_modules/.cache/yuna-verify/ext-sync-progress.png', Buffer.from(shot.data, 'base64'));
		check('设置页进度截图已保存', true, 'node_modules/.cache/yuna-verify/ext-sync-progress.png');
	} finally {
		agent.ws.close();
	}

	// 6. 关闭设置并进入编辑器布局，验证宿主分批加载 + 进度 + 不卡死
	const agent2 = await attach((await listPages()).find((p) => new URL(p.url).searchParams.get('surface') !== 'editor'));
	try {
		await agent2.evalJs(`(() => { const b = document.querySelector('.ref-settings-backdrop'); if (b) b.click(); return true; })()`);
		await sleep(800);
		const beforeEditor = evalTimeouts;
		await agent2.evalJs(`(() => {
      const b = document.querySelector('.ref-menubar-layout-switch-btn');
      if (b) b.click();
      return true;
    })()`);
		check('触发进入编辑器布局', true, '');
	} finally {
		agent2.ws.close();
	}

	// 7. 等 surface=editor 窗口出现，观察加载进度
	let editorTarget = null;
	for (let i = 0; i < 60 && !editorTarget; i += 1) {
		await sleep(2000);
		editorTarget = (await listPages()).find((p) => new URL(p.url).searchParams.get('surface') === 'editor') ?? null;
	}
	check('编辑器布局窗口已出现', !!editorTarget, editorTarget ? 'surface=editor' : '等待 120s 未出现');
	if (editorTarget) {
		const editor = await attach(editorTarget);
		try {
			const loadStart = Date.now();
			let registerSample = '';
			let editorAlive = 0;
			while (Date.now() - loadStart < 420000) {
				await sleep(2000);
				try {
					const state = await editor.evalJs(`(() => {
            const note = document.querySelector('[data-testid="extensions-sync-note"]');
            const rows = document.querySelectorAll('.ref-extensions-row');
            return {
              note: note && note.getClientRects().length > 0 ? (note.innerText || '').trim() : '',
              rows: rows.length,
            };
          })()`);
					editorAlive += 1;
					if (/正在加载/.test(state.note)) {
						registerSample = state.note;
					}
					// info 加载进度消失且列表已有条目 ⇒ 加载已结束
					if (!/正在加载/.test(state.note) && state.rows > 0) {
						break;
					}
				} catch (error) {
					console.log(`[editor probe] ${error.message}`);
				}
			}
			check('编辑器窗口观察到「正在加载 x/y」进度', /正在加载/.test(registerSample), registerSample || '(未捕获)');
			check('编辑器窗口加载期间/之后渲染线程可响应', evalTimeouts === 0, `探活 ${editorAlive} 次 / eval 超时 ${evalTimeouts} 次`);
			const shot2 = await editor.call('Page.captureScreenshot', { format: 'png' });
			await fs.writeFile('node_modules/.cache/yuna-verify/ext-sync-loading.png', Buffer.from(shot2.data, 'base64'));
			check('编辑器窗口截图已保存', true, 'node_modules/.cache/yuna-verify/ext-sync-loading.png');
		} finally {
			editor.ws.close();
		}
	}

	const failed = results.filter((r) => !r.pass);
	console.log(`\nTOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
	console.error('ERROR', e.message);
	process.exit(2);
});
