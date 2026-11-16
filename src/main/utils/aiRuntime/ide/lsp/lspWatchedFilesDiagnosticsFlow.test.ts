/**
 * @jest-environment node
 */
/**
 * 文件监听端到端链路：外部文件事件 → 客户端 watched-files 通知 → 语言服务器
 * 重新发布诊断。使用假语言服务器验证协议帧与注册链路，不依赖真实语言服务。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import { LspJsonRpcClient } from './lspJsonRpcClient';
import { buildInitializeParams } from './lspInitialize';
import { LspWatchedFilesForwarder } from './lspWatchedFilesForwarder';
import type { LspCapabilityRegistration } from './lspSessionTypes';
import type { LspWatchFactory } from './lspWatchedFilesForwarder';

/** 假语言服务器：注册 watched-files，收到通知后按变更路径发布诊断 */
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
    send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: {} } });
    return;
  }
  if (msg.method === 'initialized') {
    send({
      jsonrpc: '2.0',
      id: 100,
      method: 'client/registerCapability',
      params: {
        registrations: [{
          id: 'watched-1',
          method: 'workspace/didChangeWatchedFiles',
          registerOptions: { watchers: [{ globPattern: '**/*.ts', kind: 7 }] }
        }]
      }
    });
    return;
  }
  if (msg.method === 'workspace/didChangeWatchedFiles') {
    for (const change of msg.params.changes) {
      send({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: change.uri,
          diagnostics: [{
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            message: 'external change seen',
            severity: 1
          }]
        }
      });
    }
    return;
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

/** watcher 替身：只记录监听目录并暴露触发入口 */
class FakeWatch {
	/** 目录 → 回调 */
	readonly listeners = new Map<string, (eventType: string, filename: string | null) => void>();

	/** watcher 工厂 */
	readonly factory: LspWatchFactory = (dir, listener) => {
		this.listeners.set(dir, listener);
		return { close: () => this.listeners.delete(dir) };
	};

	/** 触发事件 */
	emit(dir: string, eventType: string, filename: string): void {
		this.listeners.get(dir)?.(eventType, filename);
	}
}

/** 等待条件成立（真实定时器） */
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await new Promise<void>((resolve) => setTimeout(resolve, 20));
	}
	throw new Error('waitFor 超时');
}

describe('文件监听外部改动触发诊断', () => {
	it('客户端通知到达服务器后重新发布诊断', async () => {
		const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-watch-e2e-'));
		const diagnostics: PublishDiagnosticsParams[] = [];
		const client = new LspJsonRpcClient(
			{ serverId: 'fake', command: process.execPath, args: ['-e', FAKE_SERVER], idleTimeoutMs: 60_000 },
			{
				onDiagnostics: (params: PublishDiagnosticsParams) => {
					diagnostics.push(params);
				},
			},
		);
		const watches = new FakeWatch();
		let forwarder: LspWatchedFilesForwarder | undefined;
		let unsubscribe: (() => void) | undefined;
		try {
			await fs.writeFile(path.join(workspaceRoot, 'a.ts'), 'export const a = 1;\n', 'utf8');
			await client.start(buildInitializeParams({ workspaceRoot }));
			const registration = await new Promise<LspCapabilityRegistration>((resolve) => {
				unsubscribe = client.onRegistration(resolve);
			});
			expect(registration.method).toBe('workspace/didChangeWatchedFiles');
			forwarder = new LspWatchedFilesForwarder({
				roots: () => [workspaceRoot],
				send: async (_serverId, changes) => {
					await client.notifyWatchedFiles(changes);
				},
				watch: watches.factory,
				flushMs: 10,
			});
			forwarder.register({ serverId: 'fake', registrationId: registration.id, options: registration.options });
			watches.emit(workspaceRoot, 'change', 'a.ts');
			await waitFor(() => diagnostics.length > 0);
			expect(diagnostics[0]?.diagnostics[0]?.message).toBe('external change seen');
		} finally {
			unsubscribe?.();
			forwarder?.close();
			await client.stop();
			await fs.rm(workspaceRoot, { recursive: true, force: true });
		}
	});
});
