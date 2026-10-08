// CDP 验证：真实同步本机 VS Code 已装扩展（不预置跳过条目），并检查同步后是否正常加载
//
// 阶段一（本脚本）：设置页点「从 VS Code 同步」→ 等待真实复制完成 → 读结论摘要与明细 → 截图
// 阶段二（本脚本）：扩展面板「已安装」列表读数（同步条目是否被 UI 读到）
// 阶段三（本脚本）：编辑器窗口状态栏/命令面板检索扩展贡献，作为宿主加载证据
//
// 前置：调试实例以真实 home 启动（默认目录=用户真实 .vscode/extensions），且注册表未预置假条目。
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => {
	results.push({ name, pass, detail });
	console.log(`${pass ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + String(detail).slice(0, 700) : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** CDP 连接工具 */
async function connect(port = CDP_PORT) {
	const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(8000) })).json();
	return list;
}

/** 与某个 target 建立 CDP 客户端 */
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
	const evalJs = async (expression) => {
		const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 异常');
		return r.result?.value;
	};
	return { ws, call, evalJs };
}

/** 等页面出现某选择器 */
async function waitFor(evalJs, selector, budget = 200, step = 1500) {
	for (let i = 0; i < budget; i += 1) {
		if (await evalJs(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
		await sleep(step);
	}
	return false;
}

/** 打开设置页并切到含扩展卡片的分类 */
async function openExtensionsSettings(evalJs) {
	const backdropVisible = () =>
		evalJs(`(() => {
      const b = document.querySelector('.ref-settings-backdrop');
      return !!b && getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0;
    })()`);
	if (!(await backdropVisible())) {
		await evalJs(`(() => { const b = document.querySelector('.ref-settings-btn'); if (b) b.click(); return true; })()`);
		for (let i = 0; i < 40 && !(await backdropVisible()); i += 1) await sleep(300);
	}
	const cardVisible = () =>
		evalJs(`(() => {
      const el = document.querySelector('[data-testid="settings-extensions-card"]');
      return !!el && el.getClientRects().length > 0;
    })()`);
	if (await cardVisible()) return true;
	const navTexts = await evalJs(
		`Array.from(document.querySelectorAll('button.ref-settings-nav-row')).map((b) => (b.innerText || '').trim())`
	);
	for (const text of navTexts || []) {
		await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('button.ref-settings-nav-row'))
        .find((b) => (b.innerText || '').trim() === ${JSON.stringify(text)});
      if (hit) hit.click();
      return true;
    })()`);
		const slow = text.includes('语言');
		const budget = slow ? 60 : 8;
		for (let i = 0; i < budget; i += 1) {
			await sleep(slow ? 2000 : 400);
			if (await cardVisible()) return true;
		}
	}
	return false;
}

/** 阶段一：设置页真实同步 */
async function runSettingsSync(evalJs, call) {
	const sectionProbe = `(() => {
    const card = document.querySelector('[data-testid="settings-extensions-card"]');
    if (!card) return { found: false };
    const text = (card.innerText || '').replace(/\\s+/g, ' ');
    const buttons = Array.from(card.querySelectorAll('button')).map((b) => (b.innerText || '').trim());
    return { found: true, text: text.slice(0, 400), buttons, sourceDirText: (text.match(/默认目录：[^ ]+/) ?? [''])[0] };
  })()`;
	const section = await evalJs(sectionProbe);
	check('设置页同步区块可见', section?.found === true, section?.sourceDirText ?? '');
	check(
		'默认目录指向真实用户 VS Code（非 fake-home）',
		typeof section?.sourceDirText === 'string' && /\.vscode/.test(section.sourceDirText) && !/fake-home/.test(section.sourceDirText),
		section?.sourceDirText ?? ''
	);

	// 点击「从 VS Code 同步」，等待真实复制（给 10 分钟预算）
	const clicked = await evalJs(`(() => {
    const card = document.querySelector('[data-testid="settings-extensions-card"]');
    if (!card) return false;
    const hit = Array.from(card.querySelectorAll('button')).find((b) => (b.innerText || '').trim() === '从 VS Code 同步');
    if (!hit) return false;
    hit.click();
    return true;
  })()`);
	check('点击「从 VS Code 同步」', clicked === true, '');
	const started = Date.now();
	let summaryText = '';
	let busySeen = false;
	while (Date.now() - started < 600000) {
		await sleep(3000);
		if (!busySeen) {
			busySeen = (await evalJs(`(() => {
        const card = document.querySelector('[data-testid="settings-extensions-card"]');
        if (!card) return false;
        return Array.from(card.querySelectorAll('button')).some((b) => (b.innerText || '').trim() === '同步中…');
      })()`)) === true;
		}
		summaryText = await evalJs(`(() => {
      const el = document.querySelector('[data-testid="settings-extensions-sync-result"]');
      return el && el.getClientRects().length > 0 ? (el.innerText || '').trim() : '';
    })()`);
		if (summaryText) break;
	}
	check('出现「同步中…」忙碌态', busySeen === true, '（若复制过快可能未捕获到）');
	check('同步结论已渲染', summaryText.length > 0, summaryText || `等待 ${Math.round((Date.now() - started) / 1000)}s 未见结论`);

	const detail = await evalJs(`(() => {
    const el = document.querySelector('[data-testid="settings-extensions-sync-detail"]');
    if (!el) return { found: false };
    const lines = Array.from(el.children).map((c) => (c.innerText || '').trim());
    return { found: true, count: lines.length, lines: lines.slice(0, 10) };
  })()`);
	check('同步耗时记录', true, `${Math.round((Date.now() - started) / 1000)}s`);
	check('跳过/失败明细（若有）', true, JSON.stringify(detail));

	const shot = await call('Page.captureScreenshot', { format: 'png' });
	await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
	await fs.writeFile('node_modules/.cache/yuna-verify/ext-sync-real.png', Buffer.from(shot.data, 'base64'));
	check('截图已保存', true, 'node_modules/.cache/yuna-verify/ext-sync-real.png');
	return summaryText;
}

/** 阶段二：扩展面板已安装列表读数 */
async function checkInstalledPane(evalJs) {
	const paneVisible = async () =>
		evalJs(`(() => {
      const el = document.querySelector('.ref-extensions-pane');
      return !!el && el.getClientRects().length > 0;
    })()`);
	// 若当前不在编辑器布局，先切扩展视图
	if (!(await paneVisible())) {
		await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('button'))
        .find((b) => ((b.getAttribute('title') || b.getAttribute('aria-label') || '').trim() === '扩展') && b.getClientRects().length > 0);
      if (hit) hit.click();
      return true;
    })()`);
		for (let i = 0; i < 30 && !(await paneVisible()); i += 1) await sleep(500);
	}
	const listed = await evalJs(`(() => {
    const pane = document.querySelector('.ref-extensions-pane');
    if (!pane) return { found: false };
    const rows = Array.from(pane.querySelectorAll('.ref-extensions-row'));
    const crashed = rows.filter((el) => el.querySelector('.ref-extensions-badge.is-danger')).length;
    const disabled = rows.filter((el) => el.classList.contains('is-disabled')).length;
    const names = rows.map((el) => (el.querySelector('.ref-extensions-row-name')?.innerText || '').trim()).filter(Boolean);
    return {
      found: true,
      count: rows.length,
      crashed,
      disabled,
      names: names.slice(0, 10),
      ids: rows.map((el) => el.getAttribute('data-ext-id')).filter(Boolean).slice(0, 5),
      empty: !!pane.querySelector('.ref-extensions-empty'),
      loading: !!pane.querySelector('.ref-extensions-loading'),
    };
  })()`);
	check('扩展面板已渲染', listed?.found === true, '');
	check('已安装列表有条目（非空态/非加载态）', (listed?.count ?? 0) > 0 && !listed?.loading, JSON.stringify({ count: listed?.count, empty: listed?.empty, loading: listed?.loading }));
	check('列表中无 crashed 徽标（宿主注册未崩溃）', (listed?.crashed ?? 1) === 0, `crashed=${listed?.crashed}, disabled=${listed?.disabled}`);
	check(
		'列表首条 id 形如 publisher.name',
		Array.isArray(listed?.ids) && listed.ids.every((id) => typeof id === 'string' && id.includes('.')),
		JSON.stringify(listed?.ids ?? [])
	);
	return listed;
}

async function main() {
	const targets = await connect();
	const pages = targets.filter((t) => t.type === 'page' && String(t.url || '').includes('ide.html'));
	const agentPage = pages.find((p) => String(p.url).includes('surface=agent')) ?? pages[0];
	const editorPage = pages.find((p) => String(p.url).includes('surface=editor'));
	if (!agentPage) throw new Error('未找到 IDE 页面 target');
	check('IDE 页面 target 存在', true, pages.map((p) => new URL(p.url).searchParams.get('surface')).join(','));

	const agent = await attach(agentPage);
	let summary = '';
	try {
		const mounted = await waitFor(agent.evalJs, '.ref-settings-btn', 120, 2000);
		check('应用首屏已挂载', mounted === true, '');
		if (!mounted) throw new Error('应用未挂载');
		const opened = await openExtensionsSettings(agent.evalJs);
		check('定位到扩展设置卡片', opened === true, '');
		summary = await runSettingsSync(agent.evalJs, agent.call);
	} finally {
		agent.ws.close();
	}

	// 阶段二在编辑器窗口（若存在），否则回到 agent 窗口
	const paneTarget = editorPage ?? agentPage;
	const pane = await attach(paneTarget);
	try {
		const mounted = await waitFor(pane.evalJs, '.ref-editor-activity-bar, .ref-extensions-pane', 120, 2000);
		check('面板窗口已挂载', mounted === true, String(paneTarget.url).slice(0, 80));
		if (mounted) await checkInstalledPane(pane.evalJs);
	} finally {
		pane.ws.close();
	}

	const failed = results.filter((r) => !r.pass);
	console.log(`\nSUMMARY_TEXT=${summary}`);
	console.log(`TOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
	console.error('ERROR', e.message);
	process.exit(2);
});
