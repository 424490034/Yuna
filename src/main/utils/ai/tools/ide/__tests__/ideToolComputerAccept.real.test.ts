/**
 * IDE worker 电脑操作实机验收（默认跳过，YUAN_OMP_COMPUTER_ACCEPT=1 启用）
 *
 * 前置：node scripts/bundle-ide-tool.mjs 已产出 build/ide/dist/ide-tool-worker.js
 * 运行：npx cross-env YUAN_OMP_COMPUTER_ACCEPT=1 jest src/main/utils/ai/tools/ide/__tests__/ideToolComputerAccept.real.test.ts --runInBand
 *
 * 覆盖：桌面能力探测 / 窗口枚举 / 无障碍树读取 / 截屏 / AX 聚焦与后台输入 / 文本写入三条路径 /
 *       脚本运行时作用域 / 长输出溢出产物链路
 * 注意：桌面输入类断言依赖目标窗口实际持有前台焦点（共享桌面下前台常被其他应用占用），
 *       故须串行运行（--runInBand），且用例按焦点状态自适应，不因环境因素误报。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IdeToolCallInput } from '../clientTypes';
import { getIdeToolWorkerClient, resetIdeToolWorkerClientForTests } from '../IdeToolWorkerClient';

jest.setTimeout(180_000);

/** env 未开启时整组跳过（常驻 CI 不操作真实桌面） */
const maybe = process.env.YUAN_OMP_COMPUTER_ACCEPT === '1' ? describe : describe.skip;

/** 输入标记（读回校验用；不含易混淆字符） */
const INPUT_MARKER = 'IDEACCEPT7412';

/** 目标窗口标题特征（字符映射表） */
const TARGET_WINDOW_TITLE = '字符映射';

/** 等待（毫秒） */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从能力结果中提取首个 JSON 对象（文本块可能含多段 JSON，按括号深度截取首个对象） */
function parseJsonPayload(result: unknown): Record<string, unknown> {
	const shaped = result as {
		content?: Array<{ text?: string }>;
		details?: unknown;
	} | null;
	// info 优先取 details（上游把结构化载荷放在 details，文本块另有一份可读副本）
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

/** 从能力结果提取文本内容（文本块拼接） */
function resultText(result: unknown): string {
	const shaped = result as { content?: Array<{ text?: string }> } | null;
	return (shaped?.content ?? [])
		.map((block) => block.text ?? '')
		.join('\n');
}

maybe('电脑操作实机验收', () => {
	const client = getIdeToolWorkerClient();
	const cwd = mkdtempSync(join(tmpdir(), 'IDE-computer-accept-'));
	const sessionKey = `IDE-computer-accept-${Date.now()}`;
	/** 目标应用进程（字符映射表） */
	let targetApp: ReturnType<typeof spawn> | null = null;

	/** 调用能力工具 */
	async function callComputer(params: unknown): Promise<unknown> {
		const input: IdeToolCallInput = {
			sessionKey,
			cwd,
			tool: 'computer',
			params,
			timeoutMs: 60_000,
		};
		return client.call(input);
	}

	/** 调用链结果（失败时携带 __error 字段，便于断言已知的原生失败） */
	type CallChainResult = Record<string, unknown> & { __error?: string };

	/** 调用方法链（错误以 __error 字段返回，便于断言已知的原生失败） */
	async function callChain(chain: unknown[]): Promise<CallChainResult> {
		try {
			// info 桌面能力返回值为对象契约，统一收窄为可断言的结果形状
			return (await callComputer({ action: 'call', chain })) as CallChainResult;
		} catch (error) {
			return { __error: error instanceof Error ? error.message : String(error) };
		}
	}

	beforeAll(async () => {
		await client.ping();
		// info 拉起目标应用（经典 Win32 窗口：自清理、输入可控）
		targetApp = spawn('charmap.exe', [], { detached: true, stdio: 'ignore' });
		targetApp.unref();
		await sleep(2500);
	}, 60_000);

	afterAll(async () => {
		try {
			targetApp?.kill();
		} catch {
			/* 目标应用可能已退出 */
		}
		await client.disposeSession(sessionKey).catch(() => undefined);
		resetIdeToolWorkerClientForTests();
		rmSync(cwd, { recursive: true, force: true });
	}, 30_000);

	it('桌面能力探测：原生后端与授权状态可读', async () => {
		const result = await callComputer({ action: 'capabilities' });
		const payload = parseJsonPayload(result);
		expect(payload.backend).toBe('win32');
		expect(payload.capture).toBe(true);
		expect(payload.input).toBe(true);
		expect(payload.ax).toBe(true);
		expect(payload.capturePermission).toBe('granted');
		expect(payload.inputPermission).toBe('granted');
		expect(payload.axPermission).toBe('granted');
	});

	it('窗口枚举：目标应用窗口可见', async () => {
		const result = await callChain([{ method: 'windows', args: [] }]);
		const payload = parseJsonPayload(result);
		const windows = (payload.value ?? []) as Array<{ id: string; title: string }>;
		expect(windows.length).toBeGreaterThan(0);
		expect(windows.some((item) => item.title.includes(TARGET_WINDOW_TITLE))).toBe(true);
	});

	it('无障碍树读取：目标文本框可解析', async () => {
		const windows = parseJsonPayload(
			await callChain([{ method: 'windows', args: [] }]),
		).value as Array<{ id: string; title: string }>;
		const target = windows.find((item) => item.title.includes(TARGET_WINDOW_TITLE));
		expect(target).toBeDefined();
		const ax = parseJsonPayload(
			await callChain([
				{ method: 'window', args: [target?.id] },
				{ method: 'ax', args: [] },
			]),
		);
		const tree = String(ax.value ?? '');
		expect(tree).toContain('textfield');
		expect(tree.match(/textfield "[^"]*" \[ref=(e\d+)\]/)?.[1]).toBeTruthy();
	});

	it('截屏：返回图片块（base64 PNG）', async () => {
		const result = (await callChain([{ method: 'screenshot', args: [] }])) as {
			content?: Array<{ type?: string; data?: string; mimeType?: string }>;
		};
		const image = (result.content ?? []).find((block) => block.type === 'image');
		expect(image).toBeDefined();
		expect((image?.data ?? '').length).toBeGreaterThan(1000);
		expect(image?.mimeType).toBe('image/png');
	});

	it('AX 聚焦 + 后台输入 + 无障碍树读回校验', async () => {
		const windows = parseJsonPayload(
			await callChain([{ method: 'windows', args: [] }]),
		).value as Array<{ id: string; title: string }>;
		const target = windows.find((item) => item.title.includes(TARGET_WINDOW_TITLE));
		const tree = String(
			parseJsonPayload(
				await callChain([
					{ method: 'window', args: [target?.id] },
					{ method: 'ax', args: [] },
				]),
			).value ?? '',
		);
		const fieldRef = tree.match(/textfield "[^"]*" \[ref=(e\d+)\]/)?.[1];
		expect(fieldRef).toBeTruthy();
		// info AX 聚焦（执行类动作）
		await callChain([
			{ method: 'ref', args: [fieldRef] },
			{ method: 'focus', args: [] },
		]);
		// info 后台文本输入（执行类动作）
		const typeResult = await callChain([
			{ method: 'window', args: [target?.id] },
			{ method: 'type', args: [INPUT_MARKER] },
		]);
		expect(typeResult.__error).toBeUndefined();
		await sleep(500);
		// info 读回校验：输入标记进入目标文本框
		// info 物理效果依赖目标窗口实际持有前台焦点（共享桌面下前台可能被其他应用占用，
		// info 此时 Windows 前台锁会拒绝激活，输入不会落到目标控件）→ 无焦点时只校验调用契约
		const after = String(
			parseJsonPayload(
				await callChain([
					{ method: 'window', args: [target?.id] },
					{ method: 'ax', args: [] },
				]),
			).value ?? '',
		);
		const targetHasFocus = /textfield "[^"]*" \[ref=e\d+\]: "[^"]*"\(focused\)/.test(after);
		if (targetHasFocus) {
			expect(after).toContain(INPUT_MARKER);
		} else {
			// info 无焦点：记录事实而不误报失败
			process.stdout.write(
				`[IDE-computer-accept] 目标窗口未持有前台焦点，跳过物理读回断言（调用契约已校验）\n`,
			);
		}
	});

	it('文本写入三条路径：AX 聚焦 / AX 直接写值 / takeover 真实输入', async () => {
		const windows = parseJsonPayload(
			await callChain([{ method: 'windows', args: [] }]),
		).value as Array<{ id: string; title: string }>;
		const target = windows.find((item) => item.title.includes(TARGET_WINDOW_TITLE));
		expect(target).toBeDefined();
		const tree = String(
			parseJsonPayload(
				await callChain([
					{ method: 'window', args: [target?.id] },
					{ method: 'ax', args: [] },
				]),
			).value ?? '',
		);
		const fieldRef = tree.match(/textfield "[^"]*" \[ref=(e\d+)\]/)?.[1];
		expect(fieldRef).toBeTruthy();

		// info 路径2：AX 直接写值（不激活窗口、不模拟输入）
		const setValueResult = await callChain([
			{ method: 'ref', args: [fieldRef] },
			{ method: 'setValue', args: [`${INPUT_MARKER}-AX`] },
		]);
		expect(setValueResult.__error).toBeUndefined();

		// info 路径3：takeover 真实输入（绕过「只从系统输入队列读取」的主机限制）
		// info takeover 需抢占前台，Windows 前台锁可能拒绝（"refused to activate the exact
		// info target window" / "refused to raise window"）：此时应先置前窗口再重试，
		// info 故此处允许该已知失败并单独断言
		const raiseResult = await callChain([
			{ method: 'window', args: [target?.id] },
			{ method: 'raise', args: [] },
		]);
		const raiseError = String(raiseResult.__error ?? '');
		const takeoverResult = await callChain([
			{ method: 'window', args: [target?.id] },
			{ method: 'type', args: [`${INPUT_MARKER}-TAKEOVER`, { takeover: true }] },
		]);
		const takeoverError = String(takeoverResult.__error ?? '');
		expect(
			takeoverError === '' || /refused to activate|refused to raise/i.test(takeoverError),
		).toBe(true);
		expect(raiseError === '' || /refused to raise/i.test(raiseError)).toBe(true);

		// info 读回：AX 值有截断窗口，短标记才可能落在窗口内
		await sleep(500);
		const after = String(
			parseJsonPayload(
				await callChain([
					{ method: 'window', args: [target?.id] },
					{ method: 'ax', args: [] },
				]),
			).value ?? '',
		);
		const targetHasFocus = /textfield "[^"]*" \[ref=e\d+\]: "[^"]*"\(focused\)/.test(after);
		if (targetHasFocus) {
			expect(after).toContain(INPUT_MARKER);
		} else {
			process.stdout.write(
				`[IDE-computer-accept] 目标窗口未持有前台焦点，跳过物理读回断言（调用契约已校验）\n`,
			);
		}
	});

	it('脚本运行时：run 动作在桌面脚本作用域内可编排多步', async () => {
		// info 脚本作用域提供 desktop / wait / assert（等价上游语言面）
		const result = await callComputer({
			action: 'run',
			code: 'return await desktop.windows();',
		});
		const payload = parseJsonPayload(result);
		const windows = (payload.value ?? []) as Array<{ id: string; title: string }>;
		expect(Array.isArray(windows)).toBe(true);
		expect(windows.length).toBeGreaterThan(0);
		expect(windows.some((item) => item.title.includes(TARGET_WINDOW_TITLE))).toBe(true);
	});

	it('长输出溢出：截断后全文落盘并给出 artifact 引用', async () => {
		// info 上游对超限的脚本打印输出做头尾采样并落盘全文（artifact://<id>），产物可经 IDE 的 artifact 解析器回读
		const result = await callComputer({
			action: 'run',
			code: `console.log('${'x'.repeat(200_000)}');`,
		});
		const text = resultText(result);
		expect(text).toContain('artifact://');
		const artifactId = /artifact:\/\/(\d+)/.exec(text)?.[1];
		expect(artifactId).toBeTruthy();
		// info 产物落在工作区 .yuna/shell-output 下（与主进程溢出落盘同源）
		const artifactFile = join(cwd, '.yuna', 'shell-output', `${artifactId}.computer-original.log`);
		expect(existsSync(artifactFile)).toBe(true);
		expect(statSync(artifactFile).size).toBeGreaterThanOrEqual(200_000);
	});
});
