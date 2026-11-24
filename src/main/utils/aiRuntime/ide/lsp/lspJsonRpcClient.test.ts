/**
 * @jest-environment node
 */
// info 主进程用例运行真实子进程与协议栈，须用 node 环境：jsdom 下依赖解析会命中
// info vscode-languageserver-types 的 browser/ESM 条件，导致 ESM 语法解析失败
import type { InitializeParams, PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import { HoverRequest, ReferencesRequest, DefinitionRequest } from 'vscode-languageserver-protocol';
import { LspJsonRpcClient } from './lspJsonRpcClient';
import type { LspClientHandlers } from './lspJsonRpcClient';
import { getPerfWatchdog, resetPerfWatchdog } from '../../perf/perfWatchdogRuntime';

/**
 * 假语言服务器：按 LSP 帧格式读写 stdio。
 * - textDocument/hover    → 正常响应（验证请求/响应往返）
 * - textDocument/definition → 不响应（验证请求超时）
 * - textDocument/references → 立即退出（验证进程崩溃时挂起请求被清理）
 * - shutdown / exit       → 正常关闭
 */
const FAKE_SERVER = String.raw`
const SEP = '\r\n\r\n';
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\r\n\r\n');
  process.stdout.write(body);
}
function handle(msg) {
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { hoverProvider: true } } });
    return;
  }
  if (msg.method === 'initialized') {
    send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: {
      uri: 'file:///fake.py',
      diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, message: 'demo', severity: 1 }]
    } });
    return;
  }
  if (msg.method === 'textDocument/hover') {
    send({ jsonrpc: '2.0', id: msg.id, result: { contents: { kind: 'markdown', value: '**int**' } } });
    return;
  }
  if (msg.method === 'textDocument/references') {
    process.exit(7);
  }
  if (msg.method === 'shutdown') {
    send({ jsonrpc: '2.0', id: msg.id, result: null });
    return;
  }
  if (msg.method === 'exit') {
    process.exit(0);
  }
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  for (;;) {
    const sep = buf.indexOf(SEP);
    if (sep < 0) return;
    const match = /Content-Length:\s*(\d+)/i.exec(buf.slice(0, sep).toString('ascii'));
    if (!match) return;
    const length = Number(match[1]);
    if (buf.length < sep + SEP.length + length) return;
    const body = buf.slice(sep + SEP.length, sep + SEP.length + length).toString('utf8');
    buf = buf.slice(sep + SEP.length + length);
    handle(JSON.parse(body));
  }
});
`;

/** 构造握手参数 */
function initParams(): InitializeParams {
	return {
		processId: process.pid,
		clientInfo: { name: 'yuna-ide-test' },
		rootUri: 'file:///workspace',
		capabilities: {},
	};
}

/** 创建指向假服务器的客户端 */
function createClient(
	handlers: LspClientHandlers = {},
	idleTimeoutMs = 60_000,
	requestTimeoutMs?: number
): LspJsonRpcClient {
	return new LspJsonRpcClient(
		{
			serverId: 'fake',
			command: process.execPath,
			args: ['-e', FAKE_SERVER],
			idleTimeoutMs,
			...(requestTimeoutMs ? { requestTimeoutMs } : {}),
		},
		handlers
	);
}

/** 等待条件成立，超时抛错 */
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
	}
	throw new Error('waitFor 超时');
}

/** 延时指定毫秒 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 文档位置参数 */
const POSITION_PARAMS = {
	textDocument: { uri: 'file:///fake.py' },
	position: { line: 0, character: 0 },
};

describe('LspJsonRpcClient 握手', () => {
	it('完成 initialize 握手并返回服务器能力', async () => {
		const client = createClient();
		try {
			const capabilities = await client.start(initParams());
			expect(capabilities.hoverProvider).toBe(true);
			expect(client.isRunning()).toBe(true);
			expect(client.serverCapabilities?.hoverProvider).toBe(true);
		} finally {
			await client.stop();
		}
	});

	it('重复握手被拒绝', async () => {
		const client = createClient();
		try {
			await client.start(initParams());
			await expect(client.start(initParams())).rejects.toThrow(/禁止重复握手/);
		} finally {
			await client.stop();
		}
	});
});

describe('LspJsonRpcClient 请求与通知', () => {
	it('请求往返返回服务器结果', async () => {
		const client = createClient();
		try {
			await client.start(initParams());
			const hover = await client.request(HoverRequest.type, POSITION_PARAMS);
			expect(hover?.contents).toEqual({ kind: 'markdown', value: '**int**' });
		} finally {
			await client.stop();
		}
	});

	it('接收服务器推送的诊断通知', async () => {
		const received: PublishDiagnosticsParams[] = [];
		const client = createClient({ onDiagnostics: (params) => received.push(params) });
		try {
			await client.start(initParams());
			await waitFor(() => received.length === 1);
			expect(received[0]!.uri).toBe('file:///fake.py');
			expect(received[0]!.diagnostics[0]!.message).toBe('demo');
		} finally {
			await client.stop();
		}
	});

	it('服务器不响应时请求按超时拒绝', async () => {
		const client = createClient();
		try {
			await client.start(initParams());
			await expect(client.request(DefinitionRequest.type, POSITION_PARAMS, 300)).rejects.toThrow(/超时/);
		} finally {
			await client.stop();
		}
	});

	it('服务器单独配置的请求超时作为缺省值生效', async () => {
		const client = createClient({}, 60_000, 250);
		try {
			await client.start(initParams());
			await expect(client.request(DefinitionRequest.type, POSITION_PARAMS)).rejects.toThrow(/超时（250ms）/);
		} finally {
			await client.stop();
		}
	});
});

describe('LspJsonRpcClient 性能采样', () => {
	afterEach(() => {
		resetPerfWatchdog();
	});

	it('成功请求写入 lsp 样本', async () => {
		resetPerfWatchdog();
		const client = createClient();
		try {
			await client.start(initParams());
			const before = getPerfWatchdog().getSampleCount('lsp');
			await client.request(HoverRequest.type, POSITION_PARAMS);
			expect(getPerfWatchdog().getSampleCount('lsp')).toBe(before + 1);
			expect(
				getPerfWatchdog().getDimensionSampleCount('lsp|server=other|operation=hover|rootScale=small')
			).toBe(1);
		} finally {
			await client.stop();
		}
	});

	it('超时请求不写入 lsp 样本', async () => {
		resetPerfWatchdog();
		const client = createClient();
		try {
			await client.start(initParams());
			const before = getPerfWatchdog().getSampleCount('lsp');
			await expect(client.request(DefinitionRequest.type, POSITION_PARAMS, 300)).rejects.toThrow(/超时/);
			expect(getPerfWatchdog().getSampleCount('lsp')).toBe(before);
		} finally {
			await client.stop();
		}
	});
});

describe('LspJsonRpcClient 空闲保活', () => {
	it('keepAlive 重置空闲计时，子进程在保留期内不自终止', async () => {
		const client = createClient({}, 400);
		try {
			await client.start(initParams());
			await sleep(250);
			client.keepAlive();
			await sleep(250);
			// info 累计 500ms 已超过原始 400ms：若 keepAlive 未重置计时，进程必已被回收
			expect(client.isRunning()).toBe(true);
			await waitFor(() => !client.isRunning(), 5000);
		} finally {
			await client.stop();
		}
	});

	it('关闭后 keepAlive 为空操作', async () => {
		const client = createClient();
		await client.start(initParams());
		await client.stop();
		expect(() => client.keepAlive()).not.toThrow();
	});
});

describe('LspJsonRpcClient 异常与关闭', () => {
	it('进程崩溃时上报错误并清理挂起请求', async () => {
		const errors: Error[] = [];
		const client = createClient({ onError: (error) => errors.push(error) });
		try {
			await client.start(initParams());
			await expect(client.request(ReferencesRequest.type, { ...POSITION_PARAMS, context: { includeDeclaration: false } })).rejects.toThrow();
			await waitFor(() => errors.length === 1);
			expect(errors[0]!.message).toMatch(/异常退出/);
			expect(client.isRunning()).toBe(false);
		} finally {
			await client.stop();
		}
	});

	it('优雅关闭后进程退出且不上报错误', async () => {
		const errors: Error[] = [];
		const client = createClient({ onError: (error) => errors.push(error) });
		await client.start(initParams());
		await client.stop();
		expect(client.isRunning()).toBe(false);
		expect(errors).toEqual([]);
	});

	it('停止后重复关闭为幂等空操作，后续请求明确报错', async () => {
		const client = createClient();
		await client.start(initParams());
		await client.stop();
		await expect(client.stop()).resolves.toBeUndefined();
		await expect(client.request(HoverRequest.type, POSITION_PARAMS)).rejects.toThrow(/连接不可用/);
	});
});
