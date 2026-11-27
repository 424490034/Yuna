/**
 * @jest-environment node
 */
// info 子代理工具声明归一：缺省/空数组/非法声明语义

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { normalizeAgentToolsDeclaration } from '../discovery/helpers';

describe('normalizeAgentToolsDeclaration', () => {
  it('缺省/null 返回 undefined（继承默认工具面）', () => {
    expect(normalizeAgentToolsDeclaration(undefined, 'a').tools).toBeUndefined();
    expect(normalizeAgentToolsDeclaration(null, 'a').tools).toBeUndefined();
  });

  it('显式空数组返回空允许清单且不告警', () => {
    const result = normalizeAgentToolsDeclaration([], 'a');
    expect(result.tools).toEqual([]);
    expect(result.warned).toBe(false);
  });

  it('逗号串/数组归一为小写去重', () => {
    expect(normalizeAgentToolsDeclaration('Read, grep, read', 'a').tools).toEqual([
      'read',
      'grep',
    ]);
    expect(normalizeAgentToolsDeclaration(['READ', 'glob'], 'a').tools).toEqual([
      'read',
      'glob',
    ]);
  });

  it('声明存在但无可用工具时告警并按空允许清单收紧', () => {
    const result = normalizeAgentToolsDeclaration(' , ', 'a');
    expect(result.tools).toEqual([]);
    expect(result.warned).toBe(true);
    const invalid = normalizeAgentToolsDeclaration(42, 'b');
    expect(invalid.tools).toEqual([]);
    expect(invalid.warned).toBe(true);
  });
});
