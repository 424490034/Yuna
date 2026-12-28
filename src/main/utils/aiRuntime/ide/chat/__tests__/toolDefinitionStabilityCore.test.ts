// info toolDefinitionStabilityCore 单测：工具名确定性排序（护前缀缓存）
// info 动态尾部分区：静态内置工具排序在前、动态 MCP 系工具贴尾，MCP 集合抖动不挪动静态前缀
import {
  isDynamicTailToolName,
  orderedToolNamesForWire,
  stableToolOrder,
} from '../toolDefinitionStabilityCore';

describe('stableToolOrder', () => {
  it('按字典序排序，与插入顺序无关', () => {
    expect(stableToolOrder(['write', 'read', 'bash'])).toEqual(['bash', 'read', 'write']);
    expect(stableToolOrder(['bash', 'read', 'write'])).toEqual(['bash', 'read', 'write']);
  });

  it('相同集合不同插入顺序产出相同结果（字节稳定）', () => {
    const a = stableToolOrder(['glob', 'grep', 'read', 'write']);
    const b = stableToolOrder(['write', 'read', 'grep', 'glob']);
    expect(a).toEqual(b);
  });

  it('空集合返回空数组', () => {
    expect(stableToolOrder([])).toEqual([]);
  });
});

describe('isDynamicTailToolName', () => {
  it('mcp__ 前缀与 MCP 资源工具判为动态', () => {
    expect(isDynamicTailToolName('mcp__demo__alpha')).toBe(true);
    expect(isDynamicTailToolName('list_mcp_resources')).toBe(true);
    expect(isDynamicTailToolName('read_mcp_resource')).toBe(true);
  });

  it('内置/前缀相似名判为静态', () => {
    expect(isDynamicTailToolName('read_file')).toBe(false);
    expect(isDynamicTailToolName('mcp_resource')).toBe(false);
    expect(isDynamicTailToolName('mcp_resource2')).toBe(false);
    expect(isDynamicTailToolName('memory_read')).toBe(false);
  });
});

describe('orderedToolNamesForWire', () => {
  it('静态段排序在前，动态段排序贴尾（MCP 抖动不挪静态位置）', () => {
    const names = [
      'write',
      'mcp__demo__beta',
      'read',
      'list_mcp_resources',
      'read_mcp_resource',
      'mcp__demo__alpha',
    ];
    expect(orderedToolNamesForWire(names)).toEqual([
      'read',
      'write',
      // info 动态段整体字典序：list（l）< mcp__（m）< read_mcp_resource（r）
      'list_mcp_resources',
      'mcp__demo__alpha',
      'mcp__demo__beta',
      'read_mcp_resource',
    ]);
  });

  it('即使字典序更靠后，动态工具仍位于全部静态工具之后', () => {
    const ordered = orderedToolNamesForWire(['workpool', 'view_image', 'mcp__a__x']);
    expect(ordered).toEqual(['view_image', 'workpool', 'mcp__a__x']);
  });

  it('与插入顺序无关（字节稳定）', () => {
    const a = orderedToolNamesForWire(['glob', 'mcp__x__y', 'read', 'list_mcp_resources']);
    const b = orderedToolNamesForWire(['list_mcp_resources', 'read', 'mcp__x__y', 'glob']);
    expect(a).toEqual(b);
  });

  it('空集合返回空数组', () => {
    expect(orderedToolNamesForWire([])).toEqual([]);
  });

  it('外置浏览器置顶，其余静态段仍按字典序稳定排列', () => {
    expect(orderedToolNamesForWire(['write', 'browser', 'read', 'mcp__x__y'])).toEqual([
      'browser',
      'read',
      'write',
      'mcp__x__y',
    ]);
  });
});
