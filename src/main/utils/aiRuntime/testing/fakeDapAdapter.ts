/**
 * 假 DAP 适配器夹具
 *
 * 口径：
 * - 以子进程脚本形式提供 stdio / socket 两种传输，真实走 Content-Length 帧；
 * - 支持 initialize / launch / configurationDone / setBreakpoints / threads /
 *   stackTrace / continue / pause / disconnect，continue 后回推 stopped 事件；
 * - 不依赖任何调试器二进制，供会话生命周期与工具层测试复用。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 传输模式 */
export type FakeDapTransport = 'stdio' | 'socket';

/** stdio 假适配器源码 */
export const FAKE_DAP_ADAPTER_SOURCE = String.raw`
const send = (payload) => {
  const json = JSON.stringify(payload);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
let seq = 1;
let buffer = Buffer.alloc(0);
const handle = (message) => {
  if (message.type !== 'request') return;
  const { seq: requestSeq, command } = message;
  const reply = (body) => send({ seq: seq++, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
  if (command === 'initialize') {
    reply({ supportsConfigurationDoneRequest: true });
    send({ seq: seq++, type: 'event', event: 'initialized' });
    return;
  }
  if (command === 'setBreakpoints') {
    const list = (message.arguments.breakpoints || []).map((item, index) => ({ id: index + 1, verified: true, line: item.line }));
    reply({ breakpoints: list });
    return;
  }
  if (command === 'threads') {
    reply({ threads: [{ id: 1, name: 'main' }] });
    return;
  }
  if (command === 'stackTrace') {
    reply({ stackFrames: [{ id: 1, name: 'main', source: { path: 'main.py' }, line: 3, column: 1 }] });
    return;
  }
  if (command === 'continue') {
    reply({ allThreadsContinued: true });
    send({ seq: seq++, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1, allThreadsStopped: true } });
    return;
  }
  if (command === 'pause') {
    reply({});
    send({ seq: seq++, type: 'event', event: 'stopped', body: { reason: 'pause', threadId: 1 } });
    return;
  }
  if (command === 'disconnect' || command === 'terminate') {
    reply({});
    send({ seq: seq++, type: 'event', event: 'terminated' });
    process.exit(0);
  }
  reply({});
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
`;

/** socket 假适配器源码（端口由 argv[2] 指定） */
export const FAKE_DAP_SOCKET_ADAPTER_SOURCE = String.raw`
const net = require('node:net');
const port = Number(process.argv[2]);
const send = (socket, payload) => {
  const json = JSON.stringify(payload);
  socket.write('Content-Length: ' + Buffer.byteLength(json, 'utf8') + '\r\n\r\n' + json);
};
const server = net.createServer((socket) => {
  let seq = 1;
  let buffer = Buffer.alloc(0);
  const handle = (message) => {
    if (message.type !== 'request') return;
    const { seq: requestSeq, command } = message;
    const reply = (body) => send(socket, { seq: seq++, type: 'response', request_seq: requestSeq, success: true, command, body: body || {} });
    if (command === 'initialize') {
      reply({ supportsConfigurationDoneRequest: true });
      send(socket, { seq: seq++, type: 'event', event: 'initialized' });
      return;
    }
    if (command === 'continue') {
      reply({});
      send(socket, { seq: seq++, type: 'event', event: 'stopped', body: { reason: 'breakpoint', threadId: 1 } });
      return;
    }
    if (command === 'disconnect' || command === 'terminate') {
      reply({});
      socket.end();
      return;
    }
    reply({});
  };
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const sep = buffer.indexOf('\r\n\r\n');
      if (sep < 0) break;
      const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, sep).toString('ascii'));
      if (!match) break;
      const length = Number(match[1]);
      const start = sep + 4;
      if (buffer.length < start + length) break;
      const body = buffer.subarray(start, start + length).toString('utf8');
      buffer = buffer.subarray(start + length);
      handle(JSON.parse(body));
    }
  });
});
server.listen(port, '127.0.0.1');
`;

/**
 * 写入假适配器脚本
 *
 * @param dir 目标目录
 * @param transport 传输模式
 * @returns 脚本绝对路径
 */
export function writeFakeDapAdapter(dir: string, transport: FakeDapTransport = 'stdio'): string {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, transport === 'socket' ? 'fake-dap-socket.js' : 'fake-dap-stdio.js');
  writeFileSync(
    file,
    transport === 'socket' ? FAKE_DAP_SOCKET_ADAPTER_SOURCE : FAKE_DAP_ADAPTER_SOURCE,
    'utf8',
  );
  return file;
}
