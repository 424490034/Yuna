import { prepareAgentUserTurn } from '../agentMessagePrepCore';

/** 真实形状的模型条目清单（id 口径与设置快照 models.entries 一致） */
const MODELS = [
  { id: 'ocm-acct1-claude-opus-4-5', displayName: 'Claude Opus 4.5' },
  { id: 'ocm-acct1-gpt-5-2', displayName: 'GPT-5.2' },
];

/** 最小预处理入参（无命令/技能/规则） */
function baseArgs(userText: string) {
  return { userText, commands: [], skills: [], rules: [] };
}

describe('prepareAgentUserTurn 模型提及消费', () => {
  it('提及消息展开标签并注入委派说明块', () => {
    const prep = prepareAgentUserTurn({
      ...baseArgs('请让 @model:ocm-acct1-claude-opus-4-5 评审这段设计'),
      modelMentions: { models: MODELS },
    });
    expect(prep.userText).toBe('请让 <model agent="m1" name="Claude Opus 4.5"/> 评审这段设计');
    expect(prep.modelMentionBlock).toContain('<system-notice>');
    expect(prep.modelMentionBlock).toContain('m1');
    expect(prep.modelMentionBlock).toContain('ocm-acct1-claude-opus-4-5');
    expect(prep.addedModelMentions).toEqual([
      { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
    ]);
    expect(prep.modelMentions).toEqual(prep.addedModelMentions);
  });

  it('既有授权复用伪名且说明块不重复发射', () => {
    const prep = prepareAgentUserTurn({
      ...baseArgs('继续问 @model:ocm-acct1-claude-opus-4-5'),
      modelMentions: {
        models: MODELS,
        existingMentions: [
          { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
        ],
      },
    });
    expect(prep.userText).toBe('继续问 <model agent="m1" name="Claude Opus 4.5"/>');
    expect(prep.modelMentionBlock).toBeNull();
    expect(prep.addedModelMentions).toEqual([]);
  });

  it('未知选择器零注入且文本原样', () => {
    const raw = '请用 @model:entry-nope 处理';
    const prep = prepareAgentUserTurn({
      ...baseArgs(raw),
      modelMentions: { models: MODELS },
    });
    expect(prep.userText).toBe(raw);
    expect(prep.modelMentionBlock).toBeNull();
    expect(prep.addedModelMentions).toEqual([]);
  });

  it('未提及消息与未启用提及消费的输出字节一致', () => {
    const raw = '普通消息，没有提及任何模型';
    const without = prepareAgentUserTurn(baseArgs(raw));
    const withUnused = prepareAgentUserTurn({
      ...baseArgs(raw),
      modelMentions: { models: MODELS },
    });
    // info 新增字段仅在启用且命中时非空，未命中时与未启用完全一致
    expect({ ...withUnused, modelMentionBlock: null, modelMentions: [], addedModelMentions: [] }).toEqual(without);
    expect(withUnused.userText).toBe(without.userText);
    expect(Buffer.byteLength(withUnused.userText, 'utf8')).toBe(
      Buffer.byteLength(without.userText, 'utf8'),
    );
  });

  it('未启用提及消费时新增字段为中性缺省', () => {
    const prep = prepareAgentUserTurn(baseArgs('@model:ocm-acct1-gpt-5-2 试试'));
    expect(prep.modelMentionBlock).toBeNull();
    expect(prep.modelMentions).toEqual([]);
    expect(prep.addedModelMentions).toEqual([]);
  });
});
