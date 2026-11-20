/**
 * MCP roster 变化与 system 前缀稳定性：设备清单可在排除 MCP 路由投影时保持字节稳定。
 */

import { makeXdevTool } from '../ideXdevCore.testHelpers';
import {
  planXdevPromptDocs,
  xdevPromptListing,
  type XdevState,
} from '../ideXdevCore';

/** 构建含固定非 MCP 设备与可变 MCP 数量的设备状态 */
function makeState(mcpCount: number): XdevState {
  const tools = new Map([
    ['ext_tool', makeXdevTool({ name: 'ext_tool', builtin: false, description: '外部设备' })],
  ]);
  for (let index = 0; index < mcpCount; index += 1) {
    const name = `mcp__fs__tool${index}`;
    tools.set(name, makeXdevTool({ name, builtin: false }));
  }
  return {
    tools,
    mountedNames: new Set(tools.keys()),
    builtInNames: new Set(),
    isActive: () => false,
  };
}

describe('MCP roster 变化只影响工具段', () => {
  it('排除 MCP 投影后设备清单字节稳定', () => {
    const before = xdevPromptListing(makeState(2), { includeMcpRoster: false });
    const after = xdevPromptListing(makeState(5), { includeMcpRoster: false });
    expect(before).toBe(after);
    expect(before).toContain('ext_tool');
    expect(before).not.toContain('mcp__');
  });

  it('默认仍广告 MCP 分组（既有行为不变）', () => {
    const before = xdevPromptListing(makeState(2));
    const after = xdevPromptListing(makeState(5));
    expect(before).not.toBe(after);
    expect(before).toContain('mcp__fs__* — 2 tools');
    expect(after).toContain('mcp__fs__* — 5 tools');
  });

  it('排除 MCP 后文档计划不内联/不目录化 MCP 设备', () => {
    const plan = planXdevPromptDocs(makeState(5), 'inline', [], { includeMcpRoster: false });
    expect([...plan.catalog.keys()].some((name) => name.startsWith('mcp__'))).toBe(false);
    expect(plan.sections.join('\n')).not.toContain('mcp__');
  });
});
