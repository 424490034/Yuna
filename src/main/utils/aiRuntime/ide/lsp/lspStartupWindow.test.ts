/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DidOpenTextDocumentNotification } from 'vscode-languageserver-protocol';
import { buildInitializeParams } from './lspInitialize';
import { LspJsonRpcClient } from './lspJsonRpcClient';
import type { LspServerSpec } from './lspServerProcess';

/** 假服务器：按模式响应 initialize 与项目加载进度 */
const SERVER_SOURCE = String.raw`
const mode = process.argv[2] || 'silent';
let buffer = Buffer.alloc(0);
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const handle = (message) => {
  if (message.method === 'initialize') {
    if (mode === 'hang') return;
    send({ jsonrpc: '2.0', id: message.id, result: { capabilities: {} } });
    return;
  }
  if (message.method === 'textDocument/didOpen' && mode === 'progress') {
    send({ jsonrpc: '2.0', method: '$/progress', params: { token: 't1', value: { kind: 'begin', title: 'index' } } });
    setTimeout(() => {
      send({ jsonrpc: '2.0', method: '$/progress', params: { token: 't1', value: { kind: 'end' } } });
    }, 20);
  }
  if (message.method === 'shutdown') {
    send({ jsonrpc: '2.0', id: message.id, result: null });
  }
  if (message.method === 'exit') {
    process.exit(0);
  }
};
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const sep = buffer.indexOf('\r\n\r\n');
    if (sep < 0) break;
    const header = buffer.subarray(0, sep).toString('ascii');
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) break;
    const length = Number(match[1]);
    const start = sep + 4;
    if (buffer.length < start + length) break;
    const body = buffer.subarray(start, start + length).toString('utf8');
    buffer = buffer.subarray(start + length);
    handle(JSON.parse(body));
  }
});
setInterval(() => {}, 1000);
`;

/** 轮询等待条件成立 */
async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error('等待条件超时');
}

describe('LSP initialize 启动窗口', () => {
	let dir: string;
	let script: string;
	/** 构造客户端 */
	const clientOf = (mode: string, extra: Partial<LspServerSpec> = {}): LspJsonRpcClient =>
		new LspJsonRpcClient({
			serverId: `fake-${mode}`,
			command: process.execPath,
			args: [script, mode],
			requestTimeoutMs: 5_000,
			...extra,
		});

	beforeAll(() => {
		dir = mkdtempSync(path.join(tmpdir(), 'lsp-startup-'));
		script = path.join(dir, 'fake-server.js');
		writeFileSync(script, SERVER_SOURCE, 'utf8');
	});

	afterAll(() => {
		rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
	});

	it('initialize 无响应时按硬 deadline 失败并整杀进程', async () => {
		const client = clientOf('hang', { startupTimeoutMs: 150 });
		await expect(client.start(buildInitializeParams({ workspaceRoot: dir }))).rejects.toThrow(/超时/);
		await waitFor(() => !client.isRunning());
	}, 10_000);

	it('首个 didOpen 前不等待项目加载', async () => {
		const client = clientOf('silent', { projectLoadSilentMs: 500 });
		await client.start(buildInitializeParams({ workspaceRoot: dir }));
		try {
			const started = Date.now();
			await client.waitForProjectLoaded();
			expect(Date.now() - started).toBeLessThan(100);
		} finally {
			await client.stop();
		}
	}, 10_000);

	it('无进度服务器按首个 didOpen 的静默窗口结算', async () => {
		const client = clientOf('silent', { projectLoadSilentMs: 80 });
		await client.start(buildInitializeParams({ workspaceRoot: dir }));
		try {
			await client.notify(DidOpenTextDocumentNotification.type, {
				textDocument: { uri: pathToFileURL(path.join(dir, 'a.ts')).toString(), languageId: 'typescript', version: 1, text: '' },
			});
			const started = Date.now();
			await client.waitForProjectLoaded();
			expect(Date.now() - started).toBeGreaterThanOrEqual(60);
		} finally {
			await client.stop();
		}
	}, 10_000);

	it('进度服务器在进度结束后提前结算，不等静默窗口', async () => {
		const client = clientOf('progress', { projectLoadSilentMs: 2_000, projectLoadQuietMs: 40 });
		await client.start(buildInitializeParams({ workspaceRoot: dir }));
		try {
			await client.notify(DidOpenTextDocumentNotification.type, {
				textDocument: { uri: pathToFileURL(path.join(dir, 'a.ts')).toString(), languageId: 'typescript', version: 1, text: '' },
			});
			const started = Date.now();
			await client.waitForProjectLoaded();
			expect(Date.now() - started).toBeLessThan(500);
		} finally {
			await client.stop();
		}
	}, 10_000);

	it('stop 时结算未完成的项目加载，避免等待方悬挂', async () => {
		const client = clientOf('silent', { projectLoadSilentMs: 5_000 });
		await client.start(buildInitializeParams({ workspaceRoot: dir }));
		await client.notify(DidOpenTextDocumentNotification.type, {
			textDocument: { uri: pathToFileURL(path.join(dir, 'a.ts')).toString(), languageId: 'typescript', version: 1, text: '' },
		});
		const pending = client.waitForProjectLoaded();
		await client.stop();
		await expect(pending).resolves.toBeUndefined();
	}, 10_000);
});
