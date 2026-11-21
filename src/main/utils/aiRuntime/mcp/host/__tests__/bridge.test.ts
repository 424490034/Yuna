/**
 * @jest-environment node
 */
// info 配置到 host spec 的桥接：stdio / http / sse / inMemory

import type { McpServerConfig } from '../../types';
import { mcpSpecFromConfig } from '../bridge';

// info 构造配置
function config(overrides: Partial<McpServerConfig>): McpServerConfig {
  return {
    id: 'id',
    name: 'fixture',
    transport: 'stdio',
    command: 'node',
    args: ['server.js'],
    env: { A: '1' },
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
    ...overrides,
  };
}

describe('mcpSpecFromConfig', () => {
  // info stdio 映射命令、环境与 cwd
  it('stdio 映射完整 spec', () => {
    const spec = mcpSpecFromConfig(config({ timeout: 1234 }), { cwd: 'C:\\project' });
    expect(spec).toMatchObject({
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
      cwd: 'C:\\project',
      env: { A: '1' },
      timeoutMs: 1234,
    });
    if (spec.transport === 'stdio') {
      expect(spec.spawnEnv.A).toBe('1');
      const pathValue = spec.spawnEnv.PATH ?? spec.spawnEnv.Path;
      expect(pathValue).toBe(process.env.PATH ?? process.env.Path);
    }
  });

  // info streamableHttp 映射为 http
  it('streamableHttp 映射为 http', () => {
    const spec = mcpSpecFromConfig(
      config({ transport: 'streamableHttp', baseUrl: 'https://example.test/mcp', headers: { X: '1' } }),
    );
    expect(spec).toMatchObject({
      transport: 'http',
      url: 'https://example.test/mcp',
      headers: { X: '1' },
    });
  });

  // info sse 映射为 sse
  it('sse 映射为 sse', () => {
    const spec = mcpSpecFromConfig(config({ transport: 'sse', baseUrl: 'https://example.test/sse' }));
    expect(spec.transport).toBe('sse');
  });

  // info inMemory 不进入 host
  it('inMemory 拒绝', () => {
    expect(() => mcpSpecFromConfig(config({ transport: 'inMemory' }))).toThrow(/inMemory/);
  });

  // info stdio 缺 command 拒绝
  it('stdio 缺 command 拒绝', () => {
    expect(() => mcpSpecFromConfig(config({ command: undefined }))).toThrow(/command/);
  });
});
