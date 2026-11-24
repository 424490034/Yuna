/**
 * @jest-environment node
 */
// info 主进程用例运行真实子进程，须用 node 环境：jsdom 环境下 setTimeout 返回数字
// info （Node Timeout 才带 unref），且依赖解析会命中依赖包的 browser/ESM 条件
import type { Readable } from 'node:stream';
import { alignServerIdleTimeoutMs, LSP_DAEMON_ALIGN_MARGIN_MS, LspServerProcess } from './lspServerProcess';
import type { LspServerExitInfo } from './lspServerProcess';

/** 假服务器：常驻不退出（用于验证启动、终止与空闲回收） */
const HOLD_SCRIPT = 'setInterval(() => {}, 1000);';

/** 延时指定毫秒 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 轮询等待条件成立，超时抛错（避免固定 sleep 造成的不稳定） */
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await sleep(20);
	}
	throw new Error('waitFor 超时');
}

/** 读取流上的首个数据块 */
function readFirstChunk(stream: Readable): Promise<string> {
	return new Promise((resolve, reject) => {
		const onData = (chunk: Buffer): void => {
			stream.off('data', onData);
			resolve(chunk.toString());
		};
		stream.on('data', onData);
		stream.once('error', reject);
	});
}

/** 以当前 Node 可执行文件启动一个脚本化的假语言服务器 */
function startFakeServer(
	script: string,
	handlers: { onExit?: (info: LspServerExitInfo) => void; onStderr?: (text: string) => void } = {},
	idleTimeoutMs = 60_000
): LspServerProcess {
	return new LspServerProcess(
		{ serverId: 'fake', command: process.execPath, args: ['-e', script], idleTimeoutMs },
		handlers
	);
}

describe('LspServerProcess 启动与 stdio', () => {
	it('启动后进程运行中并可读取 stdout', async () => {
		const proc = startFakeServer(`process.stdout.write('ready\\n'); ${HOLD_SCRIPT}`);
		try {
			expect(proc.isRunning()).toBe(true);
			expect(proc.pid).toBeGreaterThan(0);
			await expect(readFirstChunk(proc.stdout!)).resolves.toContain('ready');
		} finally {
			await proc.terminate();
		}
	});

	it('读取子进程 stderr 输出', async () => {
		const chunks: string[] = [];
		const proc = startFakeServer(`process.stderr.write('boom\\n'); ${HOLD_SCRIPT}`, {
			onStderr: (text) => chunks.push(text),
		});
		try {
			await waitFor(() => chunks.join('').includes('boom'));
		} finally {
			await proc.terminate();
		}
	});
});

describe('LspServerProcess 退出语义', () => {
	it('主动终止后进程停止且回调标记为预期退出', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = startFakeServer(HOLD_SCRIPT, { onExit: (info) => exits.push(info) });
		await proc.terminate();
		expect(proc.isRunning()).toBe(false);
		expect(exits).toHaveLength(1);
		expect(exits[0]!.expected).toBe(true);
	});

	it('进程自行退出时标记为非预期（按崩溃处理）并带出退出码', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = startFakeServer('process.exit(3);', { onExit: (info) => exits.push(info) });
		await waitFor(() => exits.length === 1);
		expect(exits[0]!.expected).toBe(false);
		expect(exits[0]!.code).toBe(3);
		expect(proc.isRunning()).toBe(false);
	});

	it('可执行文件不存在时标记为非预期退出且不抛异常', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = new LspServerProcess(
			{ serverId: 'missing', command: 'definitely-not-exists-xyz', args: [] },
			{ onExit: (info) => exits.push(info) }
		);
		await waitFor(() => exits.length === 1);
		expect(exits[0]!.expected).toBe(false);
		expect(proc.isRunning()).toBe(false);
	});

	it('未运行的进程调用终止为幂等空操作', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = startFakeServer('process.exit(0);', { onExit: (info) => exits.push(info) });
		await waitFor(() => exits.length === 1);
		await expect(proc.terminate()).resolves.toBeUndefined();
		expect(exits).toHaveLength(1);
	});
});

describe('LspServerProcess 空闲窗口对齐', () => {
	it('对齐阈值严格晚于守护器 TTL，预留标准余量', () => {
		expect(alignServerIdleTimeoutMs(1000)).toBe(1000 + LSP_DAEMON_ALIGN_MARGIN_MS);
		expect(alignServerIdleTimeoutMs(0)).toBe(LSP_DAEMON_ALIGN_MARGIN_MS);
	});

	it('心跳间隔更大时按两倍心跳窗口放宽余量', () => {
		expect(alignServerIdleTimeoutMs(1000, 40_000)).toBe(1000 + 80_000);
	});
});

describe('LspServerProcess 空闲回收', () => {
	it('空闲超时后自动回收进程', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = startFakeServer(HOLD_SCRIPT, { onExit: (info) => exits.push(info) }, 80);
		await waitFor(() => exits.length === 1);
		expect(exits[0]!.expected).toBe(true);
		// info 等待进程真正退出，避免残留子进程句柄拖住测试进程
		await waitFor(() => !proc.isRunning());
	});

	it('活动可重置空闲计时，且停止活动后仍会回收', async () => {
		const exits: LspServerExitInfo[] = [];
		const proc = startFakeServer(HOLD_SCRIPT, { onExit: (info) => exits.push(info) }, 500);
		try {
			await sleep(300);
			expect(exits).toHaveLength(0);
			proc.touch();
			await sleep(300);
			// info 累计 600ms 已超过原始 500ms 期限：若 touch 未重置计时，此处必已被回收
			expect(exits).toHaveLength(0);
			expect(proc.isRunning()).toBe(true);
			await waitFor(() => exits.length === 1, 5000);
			expect(exits[0]!.expected).toBe(true);
		} finally {
			await proc.terminate();
		}
	});
});
