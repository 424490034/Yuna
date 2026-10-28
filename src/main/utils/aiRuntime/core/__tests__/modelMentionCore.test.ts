import {
  MODEL_MENTION_TAG_RE,
  MODEL_MENTION_TOKEN_RE,
  expandModelMentions,
  findMentionableModel,
  modelMentionDisplayName,
  modelMentionTag,
  modelMentionToken,
  parseModelMentionTag,
  renderModelMentionNotice,
} from '../modelMentionCore';

/** 构造可提及模型条目（与设置快照模型条目形状一致的最小子集） */
function entry(id: string, displayName?: string): { id: string; displayName?: string } {
  return displayName === undefined ? { id } : { id, displayName };
}

/** 真实形状的模型条目清单（id 口径与设置快照 models.entries 一致） */
const CATALOG = [
  entry('ocm-acct1-claude-opus-4-5', 'Claude Opus 4.5'),
  entry('ocm-acct1-gpt-5-2', 'GPT-5.2'),
  entry('m-local-qwen3'),
];

describe('expandModelMentions 标记识别与归一化', () => {
  it('合法提及展开为标签并登记授权（含展示名）', () => {
    const result = expandModelMentions({
      text: '请让 @model:ocm-acct1-claude-opus-4-5 评审',
      models: CATALOG,
    });
    expect(result.text).toBe('请让 <model agent="m1" name="Claude Opus 4.5"/> 评审');
    expect(result.addedMentions).toEqual([
      { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
    ]);
    expect(result.mentions).toEqual(result.addedMentions);
  });

  it('行首提及无前导分隔符', () => {
    const result = expandModelMentions({
      text: '@model:m-local-qwen3 帮忙',
      models: CATALOG,
    });
    expect(result.text).toBe('<model agent="m1" name="m-local-qwen3"/> 帮忙');
  });

  it('多个不同模型按首提顺序分配伪名', () => {
    const result = expandModelMentions({
      text: '@model:ocm-acct1-gpt-5-2 和 @model:ocm-acct1-claude-opus-4-5',
      models: CATALOG,
    });
    expect(result.text).toBe(
      '<model agent="m1" name="GPT-5.2"/> 和 <model agent="m2" name="Claude Opus 4.5"/>',
    );
    expect(result.addedMentions.map((m) => m.agent)).toEqual(['m1', 'm2']);
  });

  it('同文本重复提及同一模型只登记一次且标签一致', () => {
    const result = expandModelMentions({
      text: '@model:m-local-qwen3 再看 @model:m-local-qwen3',
      models: CATALOG,
    });
    expect(result.text).toBe(
      '<model agent="m1" name="m-local-qwen3"/> 再看 <model agent="m1" name="m-local-qwen3"/>',
    );
    expect(result.addedMentions).toHaveLength(1);
  });

  it('既有授权复用伪名且不产生新增', () => {
    const result = expandModelMentions({
      text: '继续问 @model:ocm-acct1-claude-opus-4-5',
      models: CATALOG,
      existingMentions: [
        { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
      ],
    });
    expect(result.text).toBe('继续问 <model agent="m1" name="Claude Opus 4.5"/>');
    expect(result.addedMentions).toEqual([]);
    expect(result.mentions).toEqual([
      { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
    ]);
  });

  it('已占用伪名被跳过', () => {
    const result = expandModelMentions({
      text: '@model:ocm-acct1-claude-opus-4-5',
      models: CATALOG,
      takenAgents: ['m1'],
    });
    expect(result.addedMentions[0]?.agent).toBe('m2');
  });

  it('未知选择器原样保留且不登记', () => {
    const raw = '请用 @model:entry-nope 处理';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
  });
});

describe('非模型 @ 形态不误判', () => {
  it('无空白前导的 @model: 不识别（邮箱等）', () => {
    const raw = '邮箱 a@model:ocm-acct1-claude-opus-4-5 与 user@host.com';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
  });

  it('大小写不一致与空选择器不识别', () => {
    const raw = '@Model:ocm-acct1-claude-opus-4-5 与 @model: 尾随';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
  });

  it('文件引用与规则标记不受影响', () => {
    const raw = '看 @docs/a.md 和 @rule:规范';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
  });

  it('无标记文本原样透传', () => {
    const raw = '普通消息，没有任何标记';
    const result = expandModelMentions({ text: raw, models: CATALOG });
    expect(result.text).toBe(raw);
    expect(result.addedMentions).toEqual([]);
    expect(result.mentions).toEqual([]);
  });
});

describe('显示名格式化与可用性解析', () => {
  it('展示名空白裁剪，缺省回退条目 id', () => {
    expect(modelMentionDisplayName(entry('m-x', '  Qwen 3  '))).toBe('Qwen 3');
    expect(modelMentionDisplayName(entry('m-x'))).toBe('m-x');
  });

  it('展示名剔除双引号防标签属性破坏', () => {
    expect(modelMentionDisplayName(entry('m-x', 'W "Three"'))).toBe('W Three');
  });

  it('按条目 id 精确解析可用性', () => {
    expect(findMentionableModel('ocm-acct1-gpt-5-2', CATALOG)).toEqual(CATALOG[1]);
    expect(findMentionableModel(' nope ', CATALOG)).toBeNull();
    expect(findMentionableModel('', CATALOG)).toBeNull();
  });
});

describe('标签往返一致', () => {
  it('token 生成与展开识别一致', () => {
    const token = modelMentionToken('ocm-acct1-gpt-5-2');
    expect(token).toBe('@model:ocm-acct1-gpt-5-2');
    const result = expandModelMentions({ text: `用 ${token} 试`, models: CATALOG });
    expect(result.text).toBe('用 <model agent="m1" name="GPT-5.2"/> 试');
  });

  it('标签解析后重新编码恒等', () => {
    const mention = { agent: 'm7', selector: 'ignored', name: 'W Three' };
    const tag = modelMentionTag(mention);
    expect(tag).toBe('<model agent="m7" name="W Three"/>');
    const parsed = parseModelMentionTag(tag);
    expect(parsed).toEqual({ agent: 'm7', name: 'W Three' });
    expect(modelMentionTag({ ...mention, ...parsed })).toBe(tag);
  });

  it('形状非法的标签解析返回 null', () => {
    expect(parseModelMentionTag('<model agent="x1" name="A"/>')).toBeNull();
    expect(parseModelMentionTag('<model agent="m1" name="A"')).toBeNull();
    expect(parseModelMentionTag('plain text')).toBeNull();
  });

  it('全局正则有状态，归一化入口复用前重置 lastIndex', () => {
    // info 全局正则 exec 匹配后 lastIndex 前移（有状态），残留状态不得影响归一化
    MODEL_MENTION_TOKEN_RE.exec(' @model:a ');
    expect(MODEL_MENTION_TOKEN_RE.lastIndex).toBeGreaterThan(0);
    const result = expandModelMentions({ text: '用 @model:ocm-acct1-gpt-5-2 试', models: CATALOG });
    expect(result.text).toBe('用 <model agent="m1" name="GPT-5.2"/> 试');
    MODEL_MENTION_TAG_RE.exec('<model agent="m1" name="A"/>');
    const parsed = parseModelMentionTag('<model agent="m2" name="B"/>');
    expect(parsed).toEqual({ agent: 'm2', name: 'B' });
  });
});

describe('委派说明块渲染', () => {
  it('新增授权渲染 system-notice 且含伪名与选择器', () => {
    const block = renderModelMentionNotice([
      { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
    ]);
    expect(block).toContain('<system-notice>');
    expect(block).toContain('m1');
    expect(block).toContain('ocm-acct1-claude-opus-4-5');
  });

  it('无新增授权返回 null 不注入', () => {
    expect(renderModelMentionNotice([])).toBeNull();
  });
});
