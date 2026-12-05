/**
 * @jest-environment node
 */
// info 本用例运行真实子进程与协议栈，须用 node 环境
import type { InitializeParams } from 'vscode-languageserver-protocol';
import { HoverRequest } from 'vscode-languageserver-protocol';
import { LspJsonRpcClient } from '../lspJsonRpcClient';

/**
 * 假 TypeScript 语言服务器：握手后上报 tsserver 子进程退出日志并保持 wrapper 存活。
 * 用于验证「wrapper 活着但 tsserver 已死」不会被当作无诊断成功结果。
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
    setTimeout(() => {
      send({ jsonrpc: '2.0', method: 'window/logMessage', params: {
        type: 1,
        message: '[tsclient] [tsserver] Exited. Code: 23'
      } });
    }, 30);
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
setInterval(() => {}, 1000);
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

/** 文档位置参数 */
const POSITION_PARAMS = {
	textDocument: { uri: 'file:///fake.ts' },
	position: { line: 0, character: 0 },
};

describe('tsserver 子进程退出识别', () => {
	it('退出日志命中后进入失败态并快速失败后续请求', async () => {
		const errors: Error[] = [];
		const client = new LspJsonRpcClient(
			{
				serverId: 'ts',
				command: process.execPath,
				// info 追加参数让客户端识别为 TypeScript 语言服务器（实际仍运行假服务器脚本）
				args: ['-e', FAKE_SERVER, 'typescript-language-server'],
				idleTimeoutMs: 60_000,
			},
			{ onError: (error) => errors.push(error) }
		);
		try {
			await client.start(initParams());
			await waitFor(() => !client.isRunning());
			expect(client.serverStatus).toBe('error');
			await expect(client.request(HoverRequest.type, POSITION_PARAMS)).rejects.toThrow(/tsserver|lsp reload/);
			expect(errors[0]?.message).toMatch(/tsserver/);
		} finally {
			await client.stop().catch(() => undefined);
		}
	});
});
