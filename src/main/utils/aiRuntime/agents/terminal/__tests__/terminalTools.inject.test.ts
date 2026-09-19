// info 终端 AI 工具集注入测试
// info 覆盖：resident 模式注入基础工具集（重构回归防护）、claude/opencode 模式排除文件/命令工具
// info baseTools 引用链含窗口创建等重依赖，测试中以最小桩替换（仅验证注入与过滤逻辑）

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';

/** 构造最小工具桩 */
function stubTool(name: string): AnyAgentTool {
  return {
    name,
    description: `stub ${name}`,
    execute: async () => ({ status: 'ok' }),
  } as unknown as AnyAgentTool;
}

jest.mock('../../shared/baseTools', () => ({
  __esModule: true,
  getBaseTools: () => [
    stubTool('executeCommand'),
    stubTool('readFile'),
    stubTool('writeFile'),
    stubTool('appendFile'),
    stubTool('deletePath'),
    stubTool('listDirectory'),
    stubTool('checkPathExists'),
    stubTool('searchInFilesRg'),
    stubTool('openCmd'),
    stubTool('getSystemInfo'),
  ],
}));

import { getTerminalAiTools } from '../terminalTools';

describe('getTerminalAiTools', () => {
  it('resident 模式（缺省）注入基础工具集 + 终端专有工具', () => {
    const tools = getTerminalAiTools();
    const names = tools.map((t) => t.name);
    // info 终端专有工具
    expect(names).toContain('readTerminalOutput');
    expect(names).toContain('writeCommand');
    // info 基础工具集（重构回归防护：executeCommand 与文件增删改查必须可用）
    expect(names).toContain('executeCommand');
    expect(names).toContain('readFile');
    expect(names).toContain('writeFile');
    expect(names).toContain('appendFile');
    expect(names).toContain('deletePath');
    expect(names).toContain('listDirectory');
  });

  it('resident 显式模式同缺省行为，且不注入 CLI 管理工具', () => {
    const tools = getTerminalAiTools(undefined, 'resident');
    const names = tools.map((t) => t.name);
    expect(names).toContain('executeCommand');
    expect(names).toContain('writeCommand');
    expect(names).not.toContain('checkCliInstalled');
  });

  it('claude 模式排除基础文件/命令工具，保留终端专有与 CLI 管理工具', () => {
    const tools = getTerminalAiTools(undefined, 'claude');
    const names = tools.map((t) => t.name);
    expect(names).toContain('readTerminalOutput');
    expect(names).toContain('writeCommand');
    expect(names).toContain('checkCliInstalled');
    expect(names).toContain('installCli');
    expect(names).not.toContain('executeCommand');
    expect(names).not.toContain('readFile');
    expect(names).not.toContain('writeFile');
    expect(names).not.toContain('openCmd');
    // info 非排除类基础工具保留
    expect(names).toContain('getSystemInfo');
  });

  it('opencode 模式与 claude 模式一致', () => {
    const tools = getTerminalAiTools(undefined, 'opencode');
    const names = tools.map((t) => t.name);
    expect(names).not.toContain('executeCommand');
    expect(names).toContain('installCli');
    expect(names).toContain('getSystemInfo');
  });
});
