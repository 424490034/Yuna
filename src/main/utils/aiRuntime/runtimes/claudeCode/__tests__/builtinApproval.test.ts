/**
 * @jest-environment node
 */
// info builtinApproval 模块单元测试
// info 验证自动审批白名单常量（裸工具名）与内置运行时名构建函数

import {
  AUTONOMY_TOOLS_MCP_SERVER,
  AUTONOMY_TOOLS_AUTO_APPROVED,
  CLI_TOOLS_MCP_SERVER,
  CLI_TOOLS_AUTO_APPROVED,
  toBuiltinRuntimeName,
} from '../builtinApproval';

// info 测试组：AUTONOMY_TOOLS_AUTO_APPROVED 自主 Agent 工具白名单（裸工具名）
describe('builtinApproval - AUTONOMY_TOOLS_AUTO_APPROVED', () => {
  // info 测试用例：包含 cron/notify/config 自主行为工具的裸名
  it('包含 cron/notify/config 自主行为工具裸名', () => {
    expect(AUTONOMY_TOOLS_AUTO_APPROVED).toEqual(
      expect.arrayContaining([
        'cron_list',
        'cron_create',
        'cron_delete',
        'cron_trigger',
        'notify',
        'config_get',
        'config_set',
      ]),
    );
  });

  // info 测试用例：裸名不携带 mcp__ 前缀
  it('裸名不携带 mcp__ 前缀', () => {
    for (const entry of AUTONOMY_TOOLS_AUTO_APPROVED) {
      expect(entry.startsWith('mcp__')).toBe(false);
    }
  });

  // info 测试用例：经 toBuiltinRuntimeName 转换后使用 mcp__autonomy-tools__ 前缀
  it('转换后使用 mcp__autonomy-tools__ 前缀', () => {
    for (const entry of AUTONOMY_TOOLS_AUTO_APPROVED) {
      expect(toBuiltinRuntimeName(AUTONOMY_TOOLS_MCP_SERVER, entry)).toBe(
        `mcp__autonomy-tools__${entry}`,
      );
    }
  });
});

// info 测试组：CLI_TOOLS_AUTO_APPROVED CLI 工具白名单（裸工具名）
describe('builtinApproval - CLI_TOOLS_AUTO_APPROVED', () => {
  // info 测试用例：包含 cli_list/cli_search 查询类工具裸名
  it('包含 cli_list/cli_search', () => {
    expect(CLI_TOOLS_AUTO_APPROVED).toEqual(
      expect.arrayContaining(['cli_list', 'cli_search']),
    );
  });

  // info 测试用例：裸名不携带 mcp__ 前缀
  it('裸名不携带 mcp__ 前缀', () => {
    for (const entry of CLI_TOOLS_AUTO_APPROVED) {
      expect(entry.startsWith('mcp__')).toBe(false);
    }
  });

  // info 测试用例：cli_install 有安装副作用，必须排除
  it('不包含 cli_install', () => {
    expect(CLI_TOOLS_AUTO_APPROVED).not.toContain('cli_install');
  });

  // info 测试用例：经 toBuiltinRuntimeName 转换后使用 mcp__cli-tools__ 前缀
  it('转换后使用 mcp__cli-tools__ 前缀', () => {
    for (const entry of CLI_TOOLS_AUTO_APPROVED) {
      expect(toBuiltinRuntimeName(CLI_TOOLS_MCP_SERVER, entry)).toBe(
        `mcp__cli-tools__${entry}`,
      );
    }
  });
});

// info 测试组：toBuiltinRuntimeName 通用运行时名构建
describe('builtinApproval - toBuiltinRuntimeName', () => {
  // info 测试用例：yuna-tools 服务器
  it('yuna-tools + read 返回 mcp__yuna-tools__read', () => {
    expect(toBuiltinRuntimeName('yuna-tools', 'read')).toBe('mcp__yuna-tools__read');
  });

  // info 测试用例：autonomy-tools 服务器
  it('autonomy-tools + cron_list 返回 mcp__autonomy-tools__cron_list', () => {
    expect(toBuiltinRuntimeName('autonomy-tools', 'cron_list')).toBe(
      'mcp__autonomy-tools__cron_list',
    );
  });

  // info 测试用例：agent-memory 服务器
  it('agent-memory + search 返回 mcp__agent-memory__search', () => {
    expect(toBuiltinRuntimeName('agent-memory', 'search')).toBe('mcp__agent-memory__search');
  });

  // info 测试用例：已含 mcp__ 前缀的服务端名
  it('mcp__yuna-tools + write 返回 mcp__yuna-tools__write', () => {
    expect(toBuiltinRuntimeName('mcp__yuna-tools', 'write')).toBe('mcp__yuna-tools__write');
  });

  // info 测试用例：assistant 服务器
  it('assistant + navigate 返回 mcp__assistant__navigate', () => {
    expect(toBuiltinRuntimeName('assistant', 'navigate')).toBe('mcp__assistant__navigate');
  });

  // info 测试用例：工具名已是完整名时幂等返回
  it('工具名已是完整名时原样返回', () => {
    expect(toBuiltinRuntimeName('autonomy-tools', 'mcp__autonomy-tools__notify')).toBe(
      'mcp__autonomy-tools__notify',
    );
  });
});
