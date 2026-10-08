// CDP 验证：设置 → 扩展卡片 → 「从 VS Code 同步」区块真实交互
// 覆盖：区块渲染（默认目录 / 宿主引擎版本）、点击同步、结论摘要与跳过明细呈现、截图留证
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => {
	results.push({ name, pass, detail });
};

/** 复用 cdp-driver 的连接方式：定位 IDE 页面并建立 CDP 客户端 */
async function connect() {
	const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
	const page = list.find((t) => t.type === 'page' && (t.url || '').includes('ide.html'));
	if (!page) throw new Error('IDE page not found');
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 按元素中心派发真实鼠标点击 */
async function clickAt(call, x, y) {
	await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
	await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
	await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/** 在页面内点击某元素中心（取第一个有实际尺寸的可见实例，必要时滚动到可视区） */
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
	await sleep(300);
	await clickAt(call, box.x, box.y);
	return true;
}

/** 点击作用域内文本命中的按钮 */
async function clickButtonByText(call, evalJs, scopeSelector, text) {
	const box = await evalJs(`(() => {
    const scope = document.querySelector(${JSON.stringify(scopeSelector)});
    if (!scope) return null;
    const hit = Array.from(scope.querySelectorAll('button'))
      .find((b) => (b.innerText || '').trim().includes(${JSON.stringify(text)}) && b.getClientRects().length > 0);
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' });
    const r = hit.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
	if (!box) return false;
	await sleep(200);
	await clickAt(call, box.x, box.y);
	return true;
}

async function main() {
	const { ws, call, evalJs } = await connect();
	try {
		// 0. 等待应用首屏挂载（boot 动画 + monaco 语言包 + 扩展宿主引导需要较长时间）
		let mounted = false;
		for (let i = 0; i < 120 && !mounted; i += 1) {
			mounted = (await evalJs(`!!document.querySelector('.ref-settings-btn')`)) === true;
			if (!mounted) await sleep(2500);
		}
		check('应用首屏已挂载', mounted === true, mounted ? '' : '等待 300s 未见设置入口按钮');

		// 1. 打开设置页（关闭时 DOM 保留，须以 backdrop 可见性判断）
		const backdropVisible = () =>
			evalJs(`(() => {
        const b = document.querySelector('.ref-settings-backdrop');
        return !!b && getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0;
      })()`);
		if (!(await backdropVisible())) {
			// 以 DOM click 打开设置浮层（坐标点击易受入场动画/layout 抖动影响而落空）
			const ok = await evalJs(`(() => {
        const btn = document.querySelector('.ref-settings-btn');
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
			check('点击设置入口按钮', ok === true, ok ? '' : '未找到 .ref-settings-btn');
			for (let i = 0; i < 30 && !(await backdropVisible()); i += 1) await sleep(300);
		}
		check('设置页已打开', (await backdropVisible()) === true, '');

		// 2. 依次切换导航分类，直到「扩展」卡片可见（分类文案随版本变化，不做硬编码）
		const cardVisible = () =>
			evalJs(`(() => {
        const el = document.querySelector('[data-testid="settings-extensions-card"]');
        return !!el && el.getClientRects().length > 0;
      })()`);
		let found = await cardVisible();
		if (!found) {
			const navTexts = await evalJs(
				`Array.from(document.querySelectorAll('button.ref-settings-nav-row')).map((b) => (b.innerText || '').trim())`
			);
			for (const text of navTexts || []) {
				const clicked = await evalJs(`(() => {
          const hit = Array.from(document.querySelectorAll('button.ref-settings-nav-row'))
            .find((b) => (b.innerText || '').trim() === ${JSON.stringify(text)});
          if (!hit) return false;
          hit.click();
          return true;
        })()`);
				if (!clicked) continue;
				// 语言服务器面板是懒加载 chunk，dev 态首次编译较慢 → 给更长的等待预算
				const slow = text.includes('语言');
				const budget = slow ? 60 : 8;
				for (let i = 0; i < budget && !found; i += 1) {
					await sleep(slow ? 2000 : 400);
					found = await cardVisible();
				}
				if (found) {
					check('定位到含扩展卡片的设置分类', true, `分类=${text}`);
					break;
				}
			}
		}
		check('扩展卡片可见', found === true, found ? '' : '未能在任何分类下找到 settings-extensions-card');

		// 3. 同步区块渲染：标题 / 默认目录 / 宿主引擎版本 / 两个按钮
		const section = await evalJs(`(() => {
      const card = document.querySelector('[data-testid="settings-extensions-card"]');
      if (!card) return { found: false };
      const text = (card.innerText || '').replace(/\\s+/g, ' ');
      const buttons = Array.from(card.querySelectorAll('button')).map((b) => (b.innerText || '').trim());
      return {
        found: true,
        text: text.slice(0, 600),
        buttons,
        hasSync: text.includes('从 VS Code 同步扩展'),
        hasDefaultDir: /默认目录：.*\\.vscode\\\\extensions/.test(text),
        hasEngine: /宿主支持 VS Code \\d+\\.\\d+\\.\\d+/.test(text),
      };
    })()`);
		check('同步区块已渲染（标题可见）', section?.hasSync === true, section?.text?.slice(0, 200) ?? '');
		check('展示默认 VS Code 扩展目录', section?.hasDefaultDir === true, section?.text ?? '');
		check('展示宿主支持的 VS Code 版本', section?.hasEngine === true, section?.text ?? '');
		check(
			'存在「从 VS Code 同步」与「选择目录同步」按钮',
			Array.isArray(section?.buttons) && section.buttons.some((b) => b.includes('从 VS Code 同步')) && section.buttons.some((b) => b.includes('选择目录同步')),
			JSON.stringify(section?.buttons ?? [])
		);

		// 4. 点击「从 VS Code 同步」，等待结论渲染（真实扫描本机 VS Code 扩展目录）
		const clicked = await evalJs(`(() => {
      const card = document.querySelector('[data-testid="settings-extensions-card"]');
      if (!card) return false;
      const hit = Array.from(card.querySelectorAll('button'))
        .find((b) => (b.innerText || '').trim() === '从 VS Code 同步');
      if (!hit) return false;
      hit.click();
      return true;
    })()`);
		check('点击「从 VS Code 同步」', clicked === true, clicked ? '' : '未找到按钮');
		let summaryText = '';
		for (let i = 0; i < 60 && !summaryText; i += 1) {
			await sleep(500);
			summaryText = await evalJs(`(() => {
        const el = document.querySelector('[data-testid="settings-extensions-sync-result"]');
        return el && el.getClientRects().length > 0 ? (el.innerText || '').trim() : '';
      })()`);
		}
		check('同步结论已渲染', summaryText.length > 0, summaryText || '等待 30s 未见结论');
		// 本机真实 VS Code 目录的候选 id 已预置为「已停用」注册表条目 → 全部命中 already-installed，零复制
		check(
			'结论为「已导入 0 / 跳过 N / 失败 0」',
			/已导入 0 个/.test(summaryText) && /跳过 [1-9]\d* 个/.test(summaryText) && /失败 0 个/.test(summaryText),
			summaryText
		);

		// 5. 跳过明细逐条列出（含「已安装」原因与目录）
		const detail = await evalJs(`(() => {
      const el = document.querySelector('[data-testid="settings-extensions-sync-detail"]');
      if (!el) return { found: false };
      const lines = Array.from(el.children).map((c) => (c.innerText || '').trim());
      return {
        found: true,
        count: lines.length,
        lines: lines.slice(0, 3),
        hasAlreadyInstalled: lines.some((l) => l.includes('已安装')),
        hasSourceDir: lines.some((l) => l.includes('.vscode')),
      };
    })()`);
		check('跳过明细已渲染（逐条）', detail?.found === true && detail?.count > 0, JSON.stringify(detail));
		check(
			'明细如实标注「已安装」原因并带来源目录',
			detail?.hasAlreadyInstalled === true && detail?.hasSourceDir === true,
			detail?.lines?.[0] ?? ''
		);

		// 6. 截图（滚动到扩展卡片）
		await evalJs(`(() => {
      const el = document.querySelector('[data-testid="settings-extensions-card"]');
      if (el) el.scrollIntoView({ block: 'center' });
      return true;
    })()`);
		await sleep(400);
		const shot = await call('Page.captureScreenshot', { format: 'png' });
		const file = 'node_modules/.cache/yuna-verify/vscode-ext-sync.png';
		await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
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
