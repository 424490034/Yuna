// info L12 LSP 夹具：真实 stdio JSON-RPC 服务器，提供拉取诊断与 watched-files 动态注册
import process from 'node:process';

/** 输入缓冲 */
let buffer = Buffer.alloc(0);
/** 是否已收到外部文件变更 */
let watchedChanged = false;

/** 发送 JSON-RPC 消息 */
function send(message) {
  const payload = Buffer.from(JSON.stringify(message), 'utf8');
  process.stdout.write(`Content-Length: ${payload.length}\r\n\r\n`);
  process.stdout.write(payload);
}

/** 发送响应 */
function respond(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

/** 处理单条消息 */
function handle(message) {
  const method = message.method;
  if (method === 'initialize') {
    respond(message.id, {
      capabilities: {
        textDocumentSync: 1,
        diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false },
      },
      serverInfo: { name: 'l12-pull-watcher', version: '1.0.0' },
    });
    // info 初始化后动态注册文件监听能力，驱动客户端 watcher
    send({
      jsonrpc: '2.0',
      id: 100,
      method: 'client/registerCapability',
      params: {
        registrations: [
          {
            id: 'l12-watch',
            method: 'workspace/didChangeWatchedFiles',
            registerOptions: { watchers: [{ globPattern: '**/*.ts' }] },
          },
        ],
      },
    });
    return;
  }
  if (method === 'textDocument/diagnostic') {
    respond(message.id, {
      kind: 'full',
      items: [
        {
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
          severity: 1,
          source: 'l12-fixture',
          message: watchedChanged ? 'pull-after-watch' : 'pull-initial',
        },
      ],
    });
    return;
  }
  if (method === 'workspace/didChangeWatchedFiles') {
    watchedChanged = true;
    return;
  }
  if (method === 'shutdown') {
    respond(message.id, null);
    return;
  }
  if (method === 'exit') {
    process.exit(0);
  }
  if (message.id !== undefined && method) {
    respond(message.id, null);
  }
}

/** 按 Content-Length 拆帧 */
function consume() {
  for (;;) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd < 0) {
      return;
    }
    const header = buffer.subarray(0, headerEnd).toString('ascii');
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      buffer = buffer.subarray(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (buffer.length < start + length) {
      return;
    }
    const body = buffer.subarray(start, start + length).toString('utf8');
    buffer = buffer.subarray(start + length);
    try {
      handle(JSON.parse(body));
    } catch {
      // info 畸形消息不阻断后续帧
    }
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  consume();
});
process.stdin.resume();
