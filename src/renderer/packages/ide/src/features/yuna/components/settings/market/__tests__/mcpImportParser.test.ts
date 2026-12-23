/**
 * mcpImportParser 单测：市场 MCP JSON 多格式解析、transport 归一与导入冲突检测
 */

import type { McpServerConfig } from '../../../../../../../../agent-chat/src/types/mcpTypes';
import {
  findImportConflicts,
  parseMcpImportJson,
  slugifyServerId,
} from '../../../../../../../../agent-chat/src/components/settings/market/mcpImportParser';

/** 构造既有 server（冲突判定用，仅 name 参与比较） */
function existingServer(name: string): McpServerConfig {
  return {
    id: `ide.${slugifyServerId(name)}`,
    name,
    enabled: true,
    transport: 'stdio',
    autoStart: true,
    timeout: 30000,
  };
}

describe('slugifyServerId slug 生成', () => {
  it('常规名 → 小写 slug', () => {
    expect(slugifyServerId('GitHub Server')).toBe('github-server');
  });

  it('特殊字符折叠为连字符号，保留原本 - _ 字符', () => {
    expect(slugifyServerId('My Server_01.exe')).toBe('my-server_01-exe');
    expect(slugifyServerId('already-slug_1')).toBe('already-slug_1');
  });

  it('全非法字符（清洗后为空）→ 回退时间戳 mcp- 前缀', () => {
    expect(slugifyServerId('!!!')).toMatch(/^mcp-\d+$/);
    expect(slugifyServerId('')).toMatch(/^mcp-\d+$/);
  });
});

describe('parseMcpImportJson — Claude Desktop / Cursor 对象形式', () => {
  it('stdio server：command/args/env 归一，id 带 ide. 前缀，默认值齐备', () => {
    const text = JSON.stringify({
      mcpServers: {
        filesystem: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem'],
          env: { HOME: '/tmp' },
        },
      },
    });
    const result = parseMcpImportJson(text);
    expect(result.warnings).toEqual([]);
    expect(result.servers).toEqual([
      {
        id: 'ide.filesystem',
        name: 'filesystem',
        enabled: true,
        transport: 'stdio',
        autoStart: true,
        timeout: 30000,
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem'],
        env: { HOME: '/tmp' },
      },
    ]);
  });

  it('url server → transport http', () => {
    const text = JSON.stringify({
      mcpServers: { remote: { url: 'https://example.com/api' } },
    });
    const result = parseMcpImportJson(text);
    expect(result.servers).toHaveLength(1);
    expect(result.servers[0].transport).toBe('http');
    expect(result.servers[0].url).toBe('https://example.com/api');
    expect(result.servers[0].command).toBeUndefined();
  });

  it('非法条目丢弃并计入 warnings，合法条目不受影响', () => {
    const text = JSON.stringify({
      mcpServers: {
        ok: { command: 'node', args: ['a.js'] },
        broken: { onlyName: true },
      },
    });
    const result = parseMcpImportJson(text);
    expect(result.servers).toHaveLength(1);
    expect(result.servers[0].name).toBe('ok');
    expect(result.warnings).toEqual(['mcpServers: "broken" 已丢弃（既无 command 也无 url）']);
  });

  it('args/env 中的非字符串项被过滤（无有效项则字段缺省）', () => {
    const text = JSON.stringify({
      mcpServers: { mixed: { command: 'node', args: ['a.js', 42], env: { K: 1, OK: 'v' } } },
    });
    const result = parseMcpImportJson(text);
    expect(result.servers[0].args).toEqual(['a.js']);
    expect(result.servers[0].env).toEqual({ OK: 'v' });
  });
});

describe('parseMcpImportJson — mcpServers 数组形式', () => {
  it('带 name 条目按名归一，url → http', () => {
    const text = JSON.stringify({
      mcpServers: [{ name: 'remote', url: 'https://example.com/api' }],
    });
    const result = parseMcpImportJson(text);
    expect(result.servers).toEqual([
      {
        id: 'ide.remote',
        name: 'remote',
        enabled: true,
        transport: 'http',
        autoStart: true,
        timeout: 30000,
        url: 'https://example.com/api',
      },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('缺 name 条目回退 server-N 命名', () => {
    const text = JSON.stringify({ mcpServers: [{ command: 'node' }] });
    const result = parseMcpImportJson(text);
    expect(result.servers[0].name).toBe('server-1');
    expect(result.servers[0].id).toBe('ide.server-1');
  });

  it('非法条目警告携带序号，不中断后续条目解析', () => {
    const text = JSON.stringify({
      mcpServers: [{ nope: true }, { name: 'good', command: 'node' }],
    });
    const result = parseMcpImportJson(text);
    expect(result.servers.map((server) => server.name)).toEqual(['good']);
    expect(result.warnings).toEqual(['第 1 项已丢弃（既无 command 也无 url）']);
  });
});

describe('parseMcpImportJson — 顶层 server 表（无 mcpServers 包裹）', () => {
  it('全部值为 server 形状 → 按表归一，警告来源标记为 servers', () => {
    const text = JSON.stringify({
      myServer: { url: 'https://example.com/api' },
      localTool: { command: 'node' },
    });
    const result = parseMcpImportJson(text);
    expect(result.servers.map((server) => server.name)).toEqual(['myServer', 'localTool']);
    expect(result.servers[0].transport).toBe('http');
    expect(result.servers[1].transport).toBe('stdio');
    expect(result.warnings).toEqual([]);
  });

  it('存在非 server 值 → 整体不识别为 server 表（抛 invalid-json）', () => {
    const text = JSON.stringify({
      myServer: { url: 'https://example.com/api' },
      mixed: 'not-a-server',
    });
    expect(() => parseMcpImportJson(text)).toThrow('invalid-json');
  });
});

describe('parseMcpImportJson — 单 server 对象', () => {
  it('name + command 直挂顶层 → 单条 stdio', () => {
    const text = JSON.stringify({ name: 'solo', command: 'node', args: ['x.js'] });
    const result = parseMcpImportJson(text);
    expect(result.servers).toHaveLength(1);
    expect(result.servers[0].name).toBe('solo');
    expect(result.servers[0].transport).toBe('stdio');
  });

  it('缺 name → 回退 unnamed-server', () => {
    const text = JSON.stringify({ command: 'node' });
    const result = parseMcpImportJson(text);
    expect(result.servers[0].name).toBe('unnamed-server');
    expect(result.servers[0].id).toBe('ide.unnamed-server');
  });

  it('url + headers → http 且透传 headers', () => {
    const text = JSON.stringify({
      name: 'authed',
      url: 'https://example.com/api',
      headers: { Authorization: 'Bearer t' },
    });
    const result = parseMcpImportJson(text);
    expect(result.servers[0].transport).toBe('http');
    expect(result.servers[0].headers).toEqual({ Authorization: 'Bearer t' });
  });
});

describe('parseMcpImportJson — transport 归一规则', () => {
  it('url 含 eventsource 提示 → sse', () => {
    const text = JSON.stringify({
      mcpServers: { es: { url: 'https://example.com/eventsource' } },
    });
    expect(parseMcpImportJson(text).servers[0].transport).toBe('sse');
  });

  it('url 以 /sse 路径结尾 → sse', () => {
    const text = JSON.stringify({
      mcpServers: { sse: { url: 'https://example.com/sse' } },
    });
    expect(parseMcpImportJson(text).servers[0].transport).toBe('sse');
  });

  it('显式 transport 字段（sse/http）优先于 url 推断', () => {
    const sse = JSON.stringify({
      mcpServers: { a: { url: 'https://example.com/api', transport: 'sse' } },
    });
    const http = JSON.stringify({
      mcpServers: { b: { url: 'https://example.com/sse', transport: 'http' } },
    });
    expect(parseMcpImportJson(sse).servers[0].transport).toBe('sse');
    expect(parseMcpImportJson(http).servers[0].transport).toBe('http');
  });

  it('command 存在时恒为 stdio（优先级高于 url/transport 字段）', () => {
    const text = JSON.stringify({
      mcpServers: { both: { command: 'node', url: 'https://example.com/sse', transport: 'http' } },
    });
    const server = parseMcpImportJson(text).servers[0];
    expect(server.transport).toBe('stdio');
    expect(server.url).toBeUndefined();
  });
});

describe('parseMcpImportJson — enabled/autoStart/timeout 字段', () => {
  it('显式 false 才关闭 enabled/autoStart，正数 timeout 透传', () => {
    const text = JSON.stringify({
      mcpServers: { tuned: { command: 'node', enabled: false, autoStart: false, timeout: 5000 } },
    });
    const server = parseMcpImportJson(text).servers[0];
    expect(server.enabled).toBe(false);
    expect(server.autoStart).toBe(false);
    expect(server.timeout).toBe(5000);
  });

  it('非法 timeout（非正数/非数字）回退默认 30000', () => {
    const text = JSON.stringify({
      mcpServers: { bad: { command: 'node', timeout: 0 } },
    });
    expect(parseMcpImportJson(text).servers[0].timeout).toBe(30000);
  });
});

describe('parseMcpImportJson — 畸形输入（受控错误态，不崩溃）', () => {
  it('非法 JSON 文本 → 抛 invalid-json（调用方捕获呈现错误态）', () => {
    expect(() => parseMcpImportJson('{ not-json')).toThrow('invalid-json');
  });

  it('空对象 → 抛 invalid-json', () => {
    expect(() => parseMcpImportJson('{}')).toThrow('invalid-json');
  });

  it('空数组 → 抛 invalid-json', () => {
    expect(() => parseMcpImportJson('[]')).toThrow('invalid-json');
  });

  it('null 字面量 → 抛 invalid-json', () => {
    expect(() => parseMcpImportJson('null')).toThrow('invalid-json');
  });

  it('数字字面量 → 抛 invalid-json', () => {
    expect(() => parseMcpImportJson('42')).toThrow('invalid-json');
  });

  it('mcpServers 为字符串 → 抛 invalid-json', () => {
    expect(() => parseMcpImportJson(JSON.stringify({ mcpServers: 'oops' }))).toThrow('invalid-json');
  });
});

describe('findImportConflicts 导入冲突检测', () => {
  it('同名（不区分大小写）→ 返回小写 name 冲突集合', () => {
    const incoming = [existingServer('Filesystem'), existingServer('Fresh')];
    const existing = [existingServer('filesystem')];
    const conflicts = findImportConflicts(incoming, existing);
    expect(conflicts.size).toBe(1);
    expect(conflicts.has('filesystem')).toBe(true);
  });

  it('名称首尾空白 trim 后参与比较', () => {
    const incoming = [existingServer('  git  ')];
    const conflicts = findImportConflicts(incoming, [existingServer('GIT')]);
    expect(conflicts.has('git')).toBe(true);
  });

  it('无同名 → 空集合', () => {
    const conflicts = findImportConflicts([existingServer('a')], [existingServer('b')]);
    expect(conflicts.size).toBe(0);
    expect(findImportConflicts([], [existingServer('b')]).size).toBe(0);
  });
});
