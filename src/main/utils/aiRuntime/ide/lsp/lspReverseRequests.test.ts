/**
 * @jest-environment node
 */
// info LSP 反向请求应答集成测试
// info 覆盖:workspace/configuration / client/registerCapability / window/workDoneProgress/create / workspace/applyEdit

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { InitializeParams } from 'vscode-languageserver-protocol';
import { HoverRequest } from 'vscode-languageserver-protocol';
import { LspJsonRpcClient } from './lspJsonRpcClient';
import type { LspServerSpec } from './lspServerProcess';

// info 构造反向请求假服务器脚本；targetUri 为 applyEdit 的落盘目标
function makeFakeServer(targetUri: string): string {
  return String.raw`
const SEP = '\r\n\r\n';
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\r\n\r\n');
  process.stdout.write(body);
}
const TARGET_URI = ${JSON.stringify(targetUri)};
const replies = {};
let hoverId = null;
function maybeReplyHover() {
  if (hoverId === null) return;
  if (!replies[101] || !replies[102] || !replies[103] || !replies[104]) return;
  const payload = {
    config: replies[101].result ?? null,
    registered: true,
    progress: Boolean(replies[103]),
    apply: replies[104].result ?? null
  };
  send({ jsonrpc: '2.0', id: hoverId, result: { contents: { kind: 'markdown', value: JSON.stringify(payload) } } });
  hoverId = null;
}
function handle(msg) {
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: {} } });
    return;
  }
  if (msg.method === 'initialized') {
    send({ jsonrpc: '2.0', id: 101, method: 'workspace/configuration', params: { items: [{ section: 'python' }, { section: 'ghost' }] } });
    send({ jsonrpc: '2.0', id: 102, method: 'client/registerCapability', params: { registrations: [{ id: 'r1', method: 'workspace/didChangeWatchedFiles' }] } });
    send({ jsonrpc: '2.0', id: 103, method: 'window/workDoneProgress/create', params: { token: 't1' } });
    send({ jsonrpc: '2.0', id: 104, method: 'workspace/applyEdit', params: { edit: { changes: { [TARGET_URI]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, newText: 'BETA' }] } } } });
    return;
  }
  if (typeof msg.id === 'number' && msg.method === undefined) {
    replies[msg.id] = msg;
    maybeReplyHover();
    return;
  }
  if (msg.method === 'textDocument/hover') {
    hoverId = msg.id;
    maybeReplyHover();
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
}

// info 构造初始化参数
function initParams(): InitializeParams {
  return {
    processId: process.pid,
    clientInfo: { name: 'yuna-ide-test' },
    rootUri: 'file:///workspace',
    capabilities: {},
  };
}

describe('LSP 反向请求应答', () => {
  // info 四类反向请求均被应答，applyEdit 真实落盘
  it('反向请求逐项应答且 applyEdit 写入磁盘', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-reverse-'));
    const filePath = path.join(dir, 'target.txt');
    fs.writeFileSync(filePath, 'alpha', 'utf-8');
    const targetUri = pathToFileURL(filePath).toString();
    const spec: LspServerSpec = {
      serverId: 'reverse',
      command: process.execPath,
      args: ['-e', makeFakeServer(targetUri)],
      settings: { python: { analysis: { strict: true } } },
    };
    const client = new LspJsonRpcClient(spec);
    try {
      await client.start(initParams());
      const hover = await client.request(HoverRequest.type, {
        textDocument: { uri: 'file:///target.txt' },
        position: { line: 0, character: 0 },
      });
      const payload = JSON.parse((hover?.contents as { value: string }).value) as {
        config: unknown;
        registered: boolean;
        progress: boolean;
        apply: unknown;
      };
      expect(payload.config).toEqual([{ analysis: { strict: true } }, null]);
      expect(payload.registered).toBe(true);
      expect(payload.progress).toBe(true);
      expect(payload.apply).toEqual({ applied: true });
      expect(client.dynamicCapabilityMethods).toContain('workspace/didChangeWatchedFiles');
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('BETA');
    } finally {
      await client.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
