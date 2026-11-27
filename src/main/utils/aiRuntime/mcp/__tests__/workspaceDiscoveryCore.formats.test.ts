// info MCP 配置格式扩展测试：JSONC、命令数组、OpenCode/Codex 与无点回退候选
import {
  parseWorkspaceMcpConfig,
  USER_MCP_CONFIG_PATHS,
  WORKSPACE_MCP_CONFIG_PATHS,
} from '../workspaceDiscoveryCore';

describe('JSONC 与结构扩展', () => {
  it('支持注释与尾随逗号', () => {
    const raw = `{
      // 注释
      "mcpServers": {
        "fs": { "command": "npx", "args": ["-y", "pkg"], },
      },
    }`;
    const out = parseWorkspaceMcpConfig({ raw, configPath: '.mcp.json' });
    expect(out[0]).toMatchObject({ name: 'fs', transport: 'stdio', command: 'npx', args: ['-y', 'pkg'] });
  });

  it('command 数组首项为命令，其余并入参数；environment 归一为 env', () => {
    const out = parseWorkspaceMcpConfig({
      raw: JSON.stringify({
        mcp: { servers: { local: { type: 'local', command: ['node', 'server.js'], environment: { K: 'v' } } } },
      }),
      configPath: '.opencode/opencode.json',
    });
    expect(out[0]).toMatchObject({
      name: 'local',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
      env: { K: 'v' },
    });
  });

  it('http_headers 归一为 headers，httpUrl 归一为 baseUrl', () => {
    const out = parseWorkspaceMcpConfig({
      raw: JSON.stringify({
        servers: { remote: { type: 'http', httpUrl: 'https://x.test/mcp', http_headers: { A: 'b' } } },
      }),
      configPath: 'opencode.json',
    });
    expect(out[0]).toMatchObject({ transport: 'streamableHttp', baseUrl: 'https://x.test/mcp', headers: { A: 'b' } });
  });

  it('Codex config.toml 的 [mcp_servers.*] 与 env 子表', () => {
    const raw = [
      '[mcp_servers.filesystem]',
      'command = "npx"',
      'args = ["-y", "@modelcontextprotocol/server-filesystem"]',
      '',
      '[mcp_servers.filesystem.env]',
      'TOKEN = "abc"',
    ].join('\n');
    const out = parseWorkspaceMcpConfig({ raw, configPath: '.codex/config.toml' });
    expect(out[0]).toMatchObject({
      name: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem'],
      env: { TOKEN: 'abc' },
    });
  });
});

describe('来源候选路径', () => {
  it('含无点 mcp.json 回退与 OpenCode/Claude 扩展', () => {
    expect(WORKSPACE_MCP_CONFIG_PATHS).toContain('mcp.json');
    expect(WORKSPACE_MCP_CONFIG_PATHS).toContain('.opencode/opencode.json');
    expect(WORKSPACE_MCP_CONFIG_PATHS).toContain('.claude.json');
  });

  it('用户级候选含 Claude/OpenCode/Codex', () => {
    expect(USER_MCP_CONFIG_PATHS).toContain('.claude.json');
    expect(USER_MCP_CONFIG_PATHS).toContain('.config/opencode/opencode.json');
    expect(USER_MCP_CONFIG_PATHS).toContain('.codex/config.toml');
  });
});
