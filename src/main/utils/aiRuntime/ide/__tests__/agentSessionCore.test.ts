import {
  appendSubAgentLiveText,
  joinSubAgentLiveOutput,
} from '../chat/agentSessionCore';

describe('agentSessionCore 子 agent 实时输出累积', () => {
  it('增量累积按 agentId 分段且不改入参', () => {
    const base: Record<string, string> = {};
    const next = appendSubAgentLiveText(base, 'ta-1', '你好');
    expect(next).toEqual({ 'ta-1': '你好' });
    // info 纯函数：入参不被改动
    expect(base).toEqual({});
    const merged = appendSubAgentLiveText(next, 'ta-1', '，世界');
    expect(merged).toEqual({ 'ta-1': '你好，世界' });
  });

  it('空增量清空对应段并保持其他段', () => {
    const withTwo = appendSubAgentLiveText(
      appendSubAgentLiveText({}, 'ta-1', 'A'),
      'ta-2',
      'B',
    );
    const cleared = appendSubAgentLiveText(withTwo, 'ta-1', '');
    expect(cleared).toEqual({ 'ta-2': 'B' });
    // info 清空不存在的段返回原引用（省一次快照写）
    expect(appendSubAgentLiveText({}, 'ta-9', '')).toEqual({});
  });

  it('拼接输出带段前缀且跳过空段', () => {
    const map = appendSubAgentLiveText(
      appendSubAgentLiveText({}, 'ta-1', '结论一'),
      'ta-2',
      '结论二',
    );
    expect(joinSubAgentLiveOutput(map)).toBe('【ta-1】结论一\n\n【ta-2】结论二');
    expect(joinSubAgentLiveOutput({})).toBe('');
  });

  it('超长增量保留尾部截断', () => {
    let map: Record<string, string> = {};
    // info 单次写入超过上限（8000 字符）→ 仅保留尾部
    map = appendSubAgentLiveText(map, 'ta-1', 'x'.repeat(9_000) + '尾');
    const joined = joinSubAgentLiveOutput(map);
    expect(joined.length).toBeLessThan(9_100);
    expect(joined.endsWith('尾')).toBe(true);
  });
});
