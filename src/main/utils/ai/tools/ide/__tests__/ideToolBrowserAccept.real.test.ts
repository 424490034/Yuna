/**
 * IDE worker 外置浏览器实机验收（默认跳过，YUAN_OMP_BROWSER_ACCEPT=1 启用）
 *
 * 前置：node scripts/bundle-ide-tool.mjs 已产出 build/ide/dist/ide-tool-worker.js
 * 运行：npx cross-env YUAN_OMP_BROWSER_ACCEPT=1 jest src/main/utils/ai/tools/ide/__tests__/ideToolBrowserAccept.real.test.ts
 *
 * 覆盖：有头窗口打开（可见）→ 页面标题读取 → 无障碍树读取 → 元素点击生效 → 标签列举 → 关闭释放
 * 目标页面：本地临时 HTML（按钮点击后改写文档标题，交互效果可断言且无外部网络依赖）
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IdeToolCallInput } from '../clientTypes';
import { getIdeToolWorkerClient, resetIdeToolWorkerClientForTests } from '../IdeToolWorkerClient';

jest.setTimeout(300_000);

/** env 未开启时整组跳过（常驻 CI 不拉起真实浏览器） */
const maybe = process.env.YUAN_OMP_BROWSER_ACCEPT === '1' ? describe : describe.skip;

/** 目标页面的初始标题 */
const INITIAL_TITLE = 'ide-browser-accept-initial';

/** 目标页面点击后的标题 */
const CLICKED_TITLE = 'ide-browser-accept-clicked';

/** 等待（毫秒） */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从能力结果中提取首个 JSON 对象（文本块可能含多段 JSON，按括号深度截取首个对象） */
function parseJsonPayload(result: unknown): Record<string, unknown> {
	const shaped = result as { content?: Array<{ text?: string }>; details?: unknown } | null;
	if (shaped?.details && typeof shaped.details === 'object' && !Array.isArray(shaped.details)) {
		return shaped.details as Record<string, unknown>;
	}
	const text = (shaped?.content ?? []).map((block) => block.text ?? '').join('\n');
	const start = text.indexOf('{');
	if (start < 0) {
		return {};
	}
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let index = start; index < text.length; index += 1) {
		const char = text[index];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (char === '\\') {
				escaped = true;
			} else if (char === '"') {
				inString = false;
			}
			continue;
		}
		if (char === '"') {
			inString = true;
			continue;
		}
		if (char === '{') {
			depth += 1;
			continue;
		}
		if (char === '}') {
			depth -= 1;
			if (depth === 0) {
				try {
					return JSON.parse(text.slice(start, index + 1)) as Record<string, unknown>;
				} catch {
					return {};
				}
			}
		}
	}
	return {};
}

maybe('外置浏览器实机验收', () => {
	const client = getIdeToolWorkerClient();
	const cwd = mkdtempSync(join(tmpdir(), 'IDE-browser-accept-'));
	const sessionKey = `IDE-browser-accept-${Date.now()}`;
	/** 目标页面文件（本地 file:// 打开，无外部网络依赖） */
	const pagePath = join(cwd, 'accept.html');

	/** 调用能力工具 */
	async function callBrowser(params: unknown): Promise<unknown> {
		const input: IdeToolCallInput = {
			sessionKey,
			cwd,
			tool: 'browser',
			params,
			timeoutMs: 120_000,
		};
		return client.call(input);
	}

	/** 调用标签页方法链 */
	async function callTab(chain: unknown[]): Promise<unknown> {
		return callBrowser({ action: 'call', name: 'main', chain });
	}

	/** 调用能力工具（错误以 __error 字段返回，便于断言已知的原生失败） */
	async function callBrowserCatching(params: unknown): Promise<unknown> {
		try {
			return await callBrowser(params);
		} catch (error) {
			return { __error: error instanceof Error ? error.message : String(error) };
		}
	}

	beforeAll(async () => {
		await client.ping();
		writeFileSync(
			pagePath,
			`<!doctype html><html><head><title>${INITIAL_TITLE}</title></head><body>` +
				`<h1>外置浏览器验收页</h1>` +
				`<button id="go" onclick="document.title='${CLICKED_TITLE}'">点击改写标题</button>` +
				`</body></html>`,
			'utf-8',
		);
	}, 60_000);

	afterAll(async () => {
		await callBrowser({ action: 'close', name: 'main' }).catch(() => undefined);
		await client.disposeSession(sessionKey).catch(() => undefined);
		resetIdeToolWorkerClientForTests();
		rmSync(cwd, { recursive: true, force: true });
	}, 30_000);

	it('打开标签页：独立浏览器实例加载本地页面', async () => {
		const result = await callBrowser({
			action: 'open',
			name: 'main',
			url: `file:///${pagePath.replace(/\\/g, '/')}`,
		});
		const payload = parseJsonPayload(result);
		expect(payload.url).toContain('accept.html');
		expect(payload.browser).toBeTruthy();
	}, 180_000);

	it('标签列举：目标标签可见', async () => {
		const payload = parseJsonPayload(await callBrowser({ action: 'tabs' }));
		const tabs = (payload.value ?? []) as Array<{ name: string; url: string }>;
		expect(tabs.some((tab) => tab.name === 'main')).toBe(true);
	});

	it('页面标题读取：初始标题可读', async () => {
		const payload = parseJsonPayload(await callTab([{ method: 'title', args: [] }]));
		expect(String(payload.value ?? '')).toBe(INITIAL_TITLE);
	});

	it('脚本运行时：run 动作在页面脚本作用域内可编排多步', async () => {
		// info 页面脚本作用域提供 tab / page / browser / wait / assert（等价上游语言面）
		const result = await callBrowser({
			action: 'run',
			name: 'main',
			code: 'return await tab.title();',
		});
		const payload = parseJsonPayload(result);
		expect(String(payload.value ?? '')).toBe('ide-browser-accept-initial');
	});

	it('无障碍树读取：按钮元素可解析', async () => {
		const payload = parseJsonPayload(await callTab([{ method: 'ariaSnapshot', args: [] }]));
		const tree = String(payload.value ?? '');
		expect(tree).toContain('点击改写标题');
	});

	it('元素点击：交互生效（标题被改写）', async () => {
		const tree = String(
			parseJsonPayload(await callTab([{ method: 'ariaSnapshot', args: [] }])).value ?? '',
		);
		const ref = tree.match(/button[^\n]*\[ref=(e\d+)\]/)?.[1];
		expect(ref).toBeTruthy();
		await callTab([{ method: 'click', args: [`aria-ref=${ref}`] }]);
		await sleep(500);
		const payload = parseJsonPayload(await callTab([{ method: 'title', args: [] }]));
		expect(String(payload.value ?? '')).toBe(CLICKED_TITLE);
	});

	it('关闭：标签页释放', async () => {
		const result = await callBrowser({ action: 'close', name: 'main' });
		const text = JSON.stringify(result);
		expect(text).toContain('Released managed tab');
	});

	it('隔离生效：页面脚本同步死循环不挂死宿主 worker', async () => {
		// info 标签页运行在独立 worker：同步死循环只挂子线程，宿主 worker 仍可服务
		// info 上游对该场景的守卫信息为「Browser code execution hung past grace; tab killed」
		// info （该守卫仅存在于独立 worker 路径，inline 回退无此保护）
		const opened = await callBrowser({
			action: 'open',
			name: 'iso',
			url: 'https://example.com',
		});
		expect((opened as { __error?: string }).__error).toBeUndefined();

		const hung = await callBrowserCatching({
			action: 'run',
			name: 'iso',
			code: 'while (true) {}',
			timeout: 10,
		});
		const errorText = String((hung as { __error?: string }).__error ?? '');
		expect(errorText).toMatch(/hung past .*budget|released tab|tab killed/i);

		// info 宿主存活判据：随后仍能列举标签
		const tabs = await callBrowser({ action: 'tabs' });
		expect((tabs as { __error?: string }).__error).toBeUndefined();
	});
});
