/**
 * IDE worker 外置浏览器 CDP 接入实机验收（默认跳过，YUAN_OMP_BROWSER_CDP_ACCEPT=1 启用）
 *
 * 前置：node scripts/bundle-ide-tool.mjs 已产出 build/ide/dist/ide-tool-worker.js
 * 运行：npx cross-env YUAN_OMP_BROWSER_CDP_ACCEPT=1 jest src/main/utils/ai/tools/ide/__tests__/ideToolBrowserCdpAccept.real.test.ts
 *
 * 覆盖：以 app.cdp_url 接管本机已运行的 Chrome → 打开页面 → 标签列举 → 无障碍树读取 → 关闭
 * 目的：验证「复用系统 Chrome」通道（用户自己开着的浏览器）真实可用
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IdeToolCallInput } from '../clientTypes';
import { getIdeToolWorkerClient, resetIdeToolWorkerClientForTests } from '../IdeToolWorkerClient';

jest.setTimeout(300_000);

/** env 未开启时整组跳过（常驻 CI 不启动浏览器） */
const maybe = process.env.YUAN_OMP_BROWSER_CDP_ACCEPT === '1' ? describe : describe.skip;

/** 候选浏览器可执行文件（按优先级探测） */
const BROWSER_CANDIDATES = [
	process.env.YUANA_CDP_BROWSER_PATH,
	'C:/Program Files/Google/Chrome/Application/chrome.exe',
	'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
	'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter((item): item is string => typeof item === 'string' && item.length > 0);

/** 调试端口（运行时动态选取空闲端口，避免与既有实例冲突） */
let cdpPort = 9333;

/** CDP 端点 */
let cdpEndpoint = `http://127.0.0.1:${cdpPort}`;

/** 选取空闲端口（监听 0 端口由系统分配后释放） */
async function pickFreePort(): Promise<number> {
	return new Promise((resolve) => {
		const server = createServer();
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			server.close(() => resolve(port));
		});
	});
}

/** 等待（毫秒） */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 轮询等待 CDP 端点就绪（浏览器冷启动时调试端口开放较慢；用 node:http 探测以兼容测试环境） */
async function waitForCdpEndpoint(timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const info = await readCdpVersion();
		if (info) {
			return true;
		}
		await sleep(500);
	}
	return false;
}

/** 读取 CDP 版本信息（端点不可达时返回空串） */
async function readCdpVersion(): Promise<string> {
	return new Promise((resolve) => {
		const req = httpGet(`${cdpEndpoint}/json/version`, (res) => {
			let body = '';
			res.setEncoding('utf-8');
			res.on('data', (chunk) => {
				body += chunk;
			});
			res.on('end', () => {
				try {
					const parsed = JSON.parse(body) as { Browser?: string };
					resolve(parsed.Browser ?? '');
				} catch {
					resolve('');
				}
			});
		});
		req.on('error', () => resolve(''));
		req.setTimeout(2000, () => {
			req.destroy();
			resolve('');
		});
	});
}

/** 从能力结果中提取首个 JSON 对象 */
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

maybe('外置浏览器 CDP 接入实机验收', () => {
	const client = getIdeToolWorkerClient();
	const cwd = mkdtempSync(join(tmpdir(), 'IDE-cdp-accept-'));
	const profile = mkdtempSync(join(tmpdir(), 'IDE-cdp-profile-'));
	const sessionKey = `IDE-cdp-accept-${Date.now()}`;
	/** 被接管的浏览器进程 */
	let browserProcess: ReturnType<typeof spawn> | null = null;
	/** 实际使用的浏览器可执行文件 */
	let browserPath = '';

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

	beforeAll(async () => {
		browserPath = BROWSER_CANDIDATES.find((candidate) => existsSync(candidate)) ?? '';
		if (!browserPath) {
			throw new Error('未找到可用的浏览器可执行文件（CDP 接入验收需要本机 Chrome 或 Edge）');
		}
		// info 动态选取空闲端口：避免与用户既有调试实例或并发用例冲突
		cdpPort = await pickFreePort();
		cdpEndpoint = `http://127.0.0.1:${cdpPort}`;
		await client.ping();
		browserProcess = spawn(
			browserPath,
			[
				`--remote-debugging-port=${cdpPort}`,
				`--user-data-dir=${profile}`,
				'--no-first-run',
				'--no-default-browser-check',
				'about:blank',
			],
			{ detached: true, stdio: 'ignore' },
		);
		browserProcess.unref();
		// info 等待调试端口开放（冷启动可能耗时数秒）
		const ready = await waitForCdpEndpoint(20_000);
		if (!ready) {
			throw new Error('浏览器调试端口未在超时内就绪');
		}
	}, 60_000);

	afterAll(async () => {
		await callBrowser({ action: 'close', name: 'main' }).catch(() => undefined);
		try {
			browserProcess?.kill();
		} catch {
			/* 浏览器可能已退出 */
		}
		// info 等待浏览器进程释放配置文件句柄（Windows 文件锁）
		await sleep(1500);
		await client.disposeSession(sessionKey).catch(() => undefined);
		resetIdeToolWorkerClientForTests();
		rmSync(cwd, { recursive: true, force: true });
		// info 浏览器配置目录清理为尽力而为：残留文件锁不影响用例结论
		try {
			rmSync(profile, { recursive: true, force: true });
		} catch {
			/* 忽略文件锁导致的清理失败 */
		}
	}, 30_000);

	it('CDP 端点可达', async () => {
		const browser = await readCdpVersion();
		expect(browser.length).toBeGreaterThan(0);
	});

	it('app.cdp_url 接管已运行的浏览器并打开页面', async () => {
		const result = await callBrowser({
			action: 'open',
			name: 'main',
			url: 'https://example.com',
			app: { cdp_url: cdpEndpoint },
		});
		const payload = parseJsonPayload(result);
		// info kind=connected 表示复用用户既有浏览器实例（而非另起托管实例）
		expect(payload.browser).toBe('connected');
		expect(String(payload.url ?? '')).toContain('example.com');
	}, 180_000);

	it('标签列举：接管实例的标签可见', async () => {
		const payload = parseJsonPayload(await callBrowser({ action: 'tabs' }));
		const tabs = (payload.value ?? []) as Array<{ name: string; kind?: string }>;
		const target = tabs.find((tab) => tab.name === 'main');
		expect(target).toBeDefined();
		expect(target?.kind).toBe('connected');
	});

	it('页面无障碍树读取：被接管实例的页面内容可读', async () => {
		const payload = parseJsonPayload(
			await callBrowser({ action: 'call', name: 'main', chain: [{ method: 'ariaSnapshot', args: [] }] }),
		);
		expect(String(payload.value ?? '').length).toBeGreaterThan(50);
	});
});
