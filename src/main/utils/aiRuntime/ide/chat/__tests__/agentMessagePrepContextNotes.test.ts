import { prepareAgentUserTurn, type AgentPrepRule } from '../agentMessagePrepCore';

/** 最小预处理入参（无命令/技能/规则） */
function baseArgs(userText: string) {
  return { userText, commands: [], skills: [], rules: [] };
}

describe('prepareAgentUserTurn 上下文笔记自动注入', () => {
  it('未提供笔记时输出中性缺省', () => {
    const prep = prepareAgentUserTurn(baseArgs('普通消息'));
    expect(prep.contextNotesBlock).toBeNull();
  });

  it('空笔记不注入', () => {
    const prep = prepareAgentUserTurn({
      ...baseArgs('普通消息'),
      contextNotes: { text: '' },
    });
    expect(prep.contextNotesBlock).toBeNull();
  });

  it('非空笔记渲染为稳定前缀注入块', () => {
    const prep = prepareAgentUserTurn({
      ...baseArgs('普通消息'),
      contextNotes: { text: '任务状态：待验收' },
    });
    expect(prep.contextNotesBlock).toContain('任务状态：待验收');
    expect(prep.contextNotesBlock?.startsWith('【当前上下文笔记')).toBe(true);
  });

  it('笔记正文已存在于规则前缀时去重不注入', () => {
    const noteText = '共享的笔记正文';
    const rules: AgentPrepRule[] = [
      { relPath: 'AGENTS.md', content: noteText, alwaysApply: true },
    ];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      contextNotes: { text: noteText },
    });
    expect(prep.rulesSystemBlock).toContain(noteText);
    expect(prep.contextNotesBlock).toBeNull();
  });

  it('超出注入上限时截断并标注', () => {
    const prep = prepareAgentUserTurn({
      ...baseArgs('普通消息'),
      contextNotes: { text: 'y'.repeat(500), maxBytes: 48 },
    });
    expect(prep.contextNotesBlock).toContain('已截断');
  });

  it('笔记变化不改动其前面的规则前缀字节', () => {
    const rules: AgentPrepRule[] = [
      { relPath: 'AGENTS.md', content: '固定项目规则', alwaysApply: true },
    ];
    const first = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      contextNotes: { text: '第一版笔记' },
    });
    const second = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      contextNotes: { text: '第二版笔记' },
    });
    expect(first.rulesSystemBlock).toBe(second.rulesSystemBlock);
    expect(first.contextNotesBlock).not.toBe(second.contextNotesBlock);
  });
});
