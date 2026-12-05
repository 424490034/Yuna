/**
 * ACP MCP server 声明投影与会话创建下发
 *
 * @jest-environment node
 */

import { PassThrough } from 'node:stream';
import type { AcpMcpServer } from '../../../../shared/types/codeCliAcp';
import type { McpServerConfig } from '../../aiRuntime/mcp/types';
import { buildAcpMcpServers, isAcpMcpServerExposed } from '../acpMcpServersCore';
import { createAcpConnection } from '../connection';
import { createCliDialect } from '../dialect';
import { normalizeSessionUpdate } from '../normalize';

/** 构造平台 MCP 配置 */
function makeConfig(patch: Partial<McpServerConfig>): McpServerConfig {
  return {
    id: 'id',
    name: 'server',
    transport: 'stdio',
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  };
}

describe('buildAcpMcpServers', () => {
  it('投影启用中的 stdio/远程 server，跳过内置与非法配置', () => {
    const servers = buildAcpMcpServers([
      makeConfig({ name: 'local', command: 'node', args: ['server.js'], env: { A: '1' } }),
      makeConfig({ name: 'remote', transport: 'streamableHttp', baseUrl: 'https://mcp.example', headers: { X: '1' } }),
      makeConfig({ name: 'sse', transport: 'sse', baseUrl: 'https://sse.example' }),
      makeConfig({ name: 'builtin', transport: 'inMemory' }),
      makeConfig({ name: 'builtin-flag', isBuiltin: true, command: 'node' }),
      makeConfig({ name: 'disabled', isActive: false, command: 'x' }),
      makeConfig({ name: 'empty', command: '  ' }),
    ]);

    expect(servers).toEqual<AcpMcpServer[]>([
      { name: 'local', command: 'node', args: ['server.js'], env: [{ name: 'A', value: '1' }] },
      { name: 'remote', type: 'http', url: 'https://mcp.example', headers: [{ name: 'X', value: '1' }] },
      { name: 'sse', type: 'sse', url: 'https://sse.example', headers: [] },
    ]);
  });

  it('会话声明与启动窗口共用同一筛选规则', () => {
    expect(isAcpMcpServerExposed({ isActive: true, transport: 'stdio' })).toBe(true);
    expect(isAcpMcpServerExposed({ isActive: false, transport: 'stdio' })).toBe(false);
    expect(isAcpMcpServerExposed({ isActive: true, isBuiltin: true, transport: 'stdio' })).toBe(false);
    expect(isAcpMcpServerExposed({ isActive: true, transport: 'inMemory' })).toBe(false);
    expect(isAcpMcpServerExposed({ isActive: true, transport: 'streamableHttp' })).toBe(true);
  });
});

/** 构造可检查 stdin 的连接 */
function makeConnection(mcpServers: AcpMcpServer[]) {
  const childStdout = new PassThrough();
  const childStdin = new PassThrough();
  const chunks: string[] = [];
  childStdin.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf-8')));
  const fakeChild = {
    pid: 1,
    stdin: childStdin,
    stdout: childStdout,
    stderr: new PassThrough(),
    once: () => undefined,
  };
  const conn = createAcpConnection({
    cliId: 'claude-code',
    spec: { command: 'fake', args: [], env: {}, cwd: 'D:\\ws' },
    handshakeTimeoutMs: 1_000,
    mcpServers,
    dialect: createCliDialect(),
    normalize: normalizeSessionUpdate,
    events: {
      onUpdate: () => undefined,
      onPermissionRequest: () => undefined,
      onExit: () => undefined,
      onStderr: () => undefined,
    },
    spawnHandle: { child: fakeChild as never, kill: jest.fn(async () => undefined) },
  });
  return { conn, childStdout, chunks };
}

/** 完成握手 */
async function handshake(
  conn: ReturnType<typeof makeConnection>['conn'],
  stdout: PassThrough,
  chunks: string[],
): Promise<void> {
  const pending = conn.initialize();
  await Promise.resolve();
  const req = JSON.parse(chunks.find((line) => line.includes('"method":"initialize"')) ?? '{}');
  stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, authMethods: [] } })}\n`);
  await pending;
}

describe('会话创建下发 MCP server', () => {
  const declared: AcpMcpServer[] = [
    { name: 'local', command: 'node', args: ['server.js'], env: [] },
    { name: 'remote', type: 'http', url: 'https://mcp.example', headers: [] },
  ];

  it('session/new 携带声明列表', async () => {
    const { conn, childStdout, chunks } = makeConnection(declared);
    await handshake(conn, childStdout, chunks);
    const pending = conn.newSession('D:\\ws');
    await Promise.resolve();
    const req = JSON.parse(chunks.find((line) => line.includes('"method":"session/new"')) ?? '{}');
    expect(req.params.mcpServers).toEqual(declared);
    childStdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { sessionId: 's1' } })}\n`);
    await pending;
  });

  it('session/load 携带声明列表', async () => {
    const { conn, childStdout, chunks } = makeConnection(declared);
    await handshake(conn, childStdout, chunks);
    const pending = conn.loadSession('s1', 'D:\\ws', 'load');
    await Promise.resolve();
    const req = JSON.parse(chunks.find((line) => line.includes('"method":"session/load"')) ?? '{}');
    expect(req.params.mcpServers).toEqual(declared);
    childStdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: {} })}\n`);
    await pending;
  });

  it('meta 恢复同样携带声明列表', async () => {
    const { conn, childStdout, chunks } = makeConnection(declared);
    await handshake(conn, childStdout, chunks);
    const pending = conn.loadSession('s1', 'D:\\ws', 'meta');
    await Promise.resolve();
    const req = JSON.parse(chunks.find((line) => line.includes('"method":"session/new"')) ?? '{}');
    expect(req.params.mcpServers).toEqual(declared);
    childStdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { sessionId: 's2' } })}\n`);
    await pending;
  });
});
