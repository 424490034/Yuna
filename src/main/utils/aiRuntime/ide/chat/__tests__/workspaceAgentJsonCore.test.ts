import { parseWorkspaceAgentJson } from '../workspaceAgentJsonCore';

describe('parseWorkspaceAgentJson 项目级配置解析', () => {
  it('合法 JSON：三数组各自提取，非数组键归空', () => {
    const out = parseWorkspaceAgentJson(
      '{"rules":[{"id":"r1"}],"skills":"bad","subagents":[{"id":"s1"}]}',
    );
    expect(out).toEqual({
      ok: true,
      quarantined: false,
      slice: { rules: [{ id: 'r1' }], skills: [], subagents: [{ id: 's1' }] },
    });
  });

  it('空对象：三键全空', () => {
    expect(parseWorkspaceAgentJson('{}')).toEqual({
      ok: true,
      quarantined: false,
      slice: { rules: [], skills: [], subagents: [] },
    });
  });

  it('损坏 JSON：quarantined=true 且空配置', () => {
    const out = parseWorkspaceAgentJson('{"rules":');
    expect(out.ok).toBe(false);
    expect(out.quarantined).toBe(true);
    expect(out.slice).toEqual({ rules: [], skills: [], subagents: [] });
  });

  it('顶层非对象（数组/原始值）：按损坏语义隔离', () => {
    expect(parseWorkspaceAgentJson('[1,2]').quarantined).toBe(true);
    expect(parseWorkspaceAgentJson('"str"').quarantined).toBe(true);
    expect(parseWorkspaceAgentJson('null').quarantined).toBe(true);
  });
});
