// CDP 验证：编辑器布局的「扩展」视图工具栏同步入口（P9-1 第二个入口）
// 覆盖：本窗切换到 Editor 布局、打开扩展视图、同步按钮存在、点击后摘要行出现（结论与设置页同源）
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => {
	results.push({ name, pass, detail });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 列出 CDP 端口上的 IDE 页面 target */
async function listIdePages() {
	const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
	return list.filter((t) => t.type === 'page' && !String(t.url || '').startsWith('devtools://'));
}

/** 连接到指定页面并返回带 eval/call 的 CDP 客户端 */
async function connectTo(page) {
	const ws = new WebSocket(page.webSocketDebuggerUrl);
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

/** 按元素中心派发真实鼠标点击 */
async function clickAt(call, x, y) {
	await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
	await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
	await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/** 点击页面上首个匹配选择器的可见元素 */
async function clickSelector(call, evalJs, selector) {
	const box = await evalJs(`(() => {
    const el = Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
      .find((n) => n.getClientRects().length > 0);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
	if (!box) return false;
	await sleep(250);
	await clickAt(call, box.x, box.y);
	return true;
}

/**
 * 本窗切换到 Editor 布局。
 * 先试元素 click；无效时在页面内合成完整 PointerEvent 序列（部分布局切换按钮只认真实指针序列）。
 */
async function switchToEditorLayout(evalJs) {
	const targetExpr = `(() => {
    const byClass = document.querySelector('.ref-menubar-layout-switch-btn');
    if (byClass) return byClass;
    return [...document.querySelectorAll('button,[role=button]')]
      .find((el) => (el.textContent ?? '').trim() === '新建 Editor 布局') ?? null;
  })()`;
	const clickedNative = await evalJs(`(() => {
    const el = ${targetExpr};
    if (!el) return false;
    el.click();
    return true;
  })()`);
	for (let i = 0; i < 6; i += 1) {
		await sleep(1000);
		if (await evalJs(`!!document.querySelector('.ref-editor-activity-bar')`)) {
			return { found: true, path: 'native-click', clickedNative };
		}
	}
	const synthetic = await evalJs(`(() => {
    const el = ${targetExpr};
    if (!el) return 'not-found';
    const r = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', init));
    el.dispatchEvent(new MouseEvent('mousedown', init));
    el.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...init, buttons: 0 }));
    return 'dispatched';
  })()`);
	return { found: false, path: `synthetic-${synthetic}`, clickedNative };
}

async function main() {
	const pages = await listIdePages();
	// 优先连独立的 Editor 布局窗口（surface=editor）；不存在时才在 agent 窗口内切换布局
	const page =
		pages.find((p) => (p.url || '').includes('surface=editor')) ??
		pages.find((p) => (p.url || '').includes('ide.html')) ??
		pages[0];
	if (!page) throw new Error('未找到 IDE 页面 target');
	const { ws, call, evalJs } = await connectTo(page);
	try {
		// 1. 等待应用挂载
		let mounted = false;
		for (let i = 0; i < 120 && !mounted; i += 1) {
			mounted = (await evalJs(`!!document.querySelector('.ref-editor-activity-bar, .ref-menubar-layout-switch-btn')`)) === true;
			if (!mounted) await sleep(2000);
		}
		check('应用首屏已挂载', mounted === true, '');
		if (!mounted) throw new Error('应用未挂载');

		// 1.5 关闭可能仍打开的设置浮层（避免遮挡布局切换按钮）
		await evalJs(`(() => {
      const b = document.querySelector('.ref-settings-backdrop');
      if (b && getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0) b.click();
      return true;
    })()`);
		await sleep(500);

		// 2. 本窗切到 Editor 布局（编辑器壳为懒加载 chunk，dev 态首次编译较慢）
		if (!(await evalJs(`!!document.querySelector('.ref-editor-activity-bar')`))) {
			const switched = await switchToEditorLayout(evalJs);
			check('触发切换 Editor 布局', switched.clickedNative === true || switched.path !== 'not-found', JSON.stringify(switched));
		}
		let editorReady = false;
		for (let i = 0; i < 120 && !editorReady; i += 1) {
			editorReady = (await evalJs(`!!document.querySelector('.ref-editor-activity-bar')`)) === true;
			if (!editorReady) await sleep(2000);
		}
		check('编辑器活动栏已挂载', editorReady === true, '');
		if (!editorReady) throw new Error('编辑器布局不可达');

		// 3. 打开扩展视图（活动栏 title=扩展 的按钮）
		const activated = await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('.ref-editor-activity-bar button'))
        .find((b) => ((b.getAttribute('title') || b.getAttribute('aria-label') || '').trim() === '扩展'));
      if (!hit) return false;
      hit.click();
      return true;
    })()`);
		check('切换到扩展视图', activated === true, activated ? '' : '未找到扩展视图按钮');
		let paneReady = false;
		for (let i = 0; i < 30 && !paneReady; i += 1) {
			await sleep(500);
			paneReady = (await evalJs(`!!document.querySelector('.ref-extensions-pane')`)) === true;
		}
		check('扩展面板已渲染', paneReady === true, '');

		// 4. 工具栏同步按钮存在
		const syncBtn = await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('.ref-extensions-pane .ref-editor-sidebar-action'))
        .find((b) => (b.getAttribute('aria-label') || '').includes('从 VS Code 同步'));
      return hit ? { found: true, label: hit.getAttribute('aria-label'), busy: hit.getAttribute('aria-busy'), disabled: hit.disabled === true } : { found: false };
    })()`);
		check('面板工具栏存在「从 VS Code 同步」按钮', syncBtn?.found === true, JSON.stringify(syncBtn));

		// 5. 点击同步 → 摘要行出现（本机真实目录已全部预置为已装，零复制）
		const clickedSync = await clickSelector(call, evalJs, '.ref-extensions-pane .ref-editor-sidebar-action[aria-label*="从 VS Code 同步"]');
		check('点击面板同步按钮', clickedSync === true, '');
		let noteText = '';
		for (let i = 0; i < 60 && !noteText; i += 1) {
			await sleep(500);
			noteText = await evalJs(`(() => {
        const el = document.querySelector('[data-testid="extensions-sync-note"]');
        return el && el.getClientRects().length > 0 ? (el.innerText || '').trim() : '';
      })()`);
		}
		check('面板同步摘要已渲染', noteText.length > 0, noteText || '等待 30s 未见摘要');
		check('面板摘要为「已导入 0 / 失败 0」', /已导入 0 个/.test(noteText) && /失败 0 个/.test(noteText), noteText);

		// 6. 截图
		const shot = await call('Page.captureScreenshot', { format: 'png' });
		await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
		const file = 'node_modules/.cache/yuna-verify/ext-sync-pane.png';
		await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
		check('截图已保存', true, file);
	} finally {
		ws.close();
	}

	const failed = results.filter((r) => !r.pass);
	for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`);
	console.log(`\nTOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
	console.error('ERROR', e.message);
	process.exit(2);
});
