/**
 * personaCardCodec 单测：V1/V2/V3、JSON/PNG、宏展开与编译。
 */
import {
  cardFromPngBytes,
  cardToJsonText,
  compileCard,
  expandCardMacros,
  normalizeCardObject,
  parseCardFile,
  summarizeCard,
} from '../personaCardCodec';

/** 构造 V2 卡 */
function v2Card() {
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '测试角色',
      description: '一位用于测试的角色。',
      personality: '冷静、直接',
      scenario: '在测试环境中对话。',
      first_mes: '你好，{{user}}。',
      mes_example: '{{char}}: 开始测试。',
      creator_notes: '测试备注',
      system_prompt: '保持简洁。',
      post_history_instructions: '不要替用户行动。',
      alternate_greetings: ['另一个开场白'],
      group_only_greetings: ['群聊开场白'],
      tags: ['测试', '助手'],
      creator: 'tester',
      character_version: '1.0',
      extensions: { regex_scripts: [{ name: 'stored' }] },
      character_book: { entries: [{ keys: ['测试'], content: '世界书内容' }] },
    },
  };
}

/** 构造带 tEXt 块的 PNG */
function pngWithText(keyword: string, text: string): Uint8Array {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const type = Buffer.from('tEXt', 'ascii');
  const encoded = Buffer.from(text, 'utf8').toString('base64');
  const data = Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(encoded, 'latin1')]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  const iendLength = Buffer.alloc(4);
  const iendType = Buffer.from('IEND', 'ascii');
  const iendCrc = Buffer.alloc(4);
  return new Uint8Array(Buffer.concat([signature, length, type, data, crc, iendLength, iendType, iendCrc]));
}

describe('normalizeCardObject', () => {
  it('归一 V2 嵌套卡并保留世界书与扩展', () => {
    const card = normalizeCardObject(v2Card());
    expect(card?.data.name).toBe('测试角色');
    expect(card?.data.alternate_greetings).toEqual(['另一个开场白']);
    expect(card?.data.group_only_greetings).toEqual(['群聊开场白']);
    expect(card?.data.character_book).toEqual({ entries: [{ keys: ['测试'], content: '世界书内容' }] });
    expect(card?.data.extensions).toEqual({ regex_scripts: [{ name: 'stored' }] });
  });

  it('兼容 V1 平铺字段', () => {
    const card = normalizeCardObject({
      char_name: '旧卡',
      char_persona: '旧描述',
      world_scenario: '旧场景',
      char_greeting: '旧开场',
      example_dialogue: '旧示例',
    });
    expect(card?.data.name).toBe('旧卡');
    expect(card?.data.description).toBe('旧描述');
    expect(card?.data.scenario).toBe('旧场景');
    expect(card?.data.first_mes).toBe('旧开场');
    expect(card?.data.mes_example).toBe('旧示例');
  });

  it('缺少角色名时返回 null', () => {
    expect(normalizeCardObject({ data: { description: '无名字' } })).toBeNull();
    expect(normalizeCardObject(null)).toBeNull();
  });
});

describe('parseCardFile', () => {
  it('解析 JSON 卡', () => {
    const parsed = parseCardFile('card.json', new TextEncoder().encode(JSON.stringify(v2Card())));
    expect(parsed?.container).toBe('json');
    expect(parsed?.card.data.name).toBe('测试角色');
  });

  it('解析 PNG 卡的 chara 文本块', () => {
    const bytes = pngWithText('chara', JSON.stringify(v2Card()));
    const parsed = parseCardFile('card.png', bytes);
    expect(parsed?.container).toBe('png');
    expect(parsed?.card.data.name).toBe('测试角色');
  });

  it('优先解析 ccv3 文本块', () => {
    const v3 = { ...v2Card(), data: { ...v2Card().data, name: 'V3 角色' } };
    const bytes = pngWithText('ccv3', JSON.stringify(v3));
    expect(cardFromPngBytes(bytes)?.data.name).toBe('V3 角色');
  });

  it('非法字节返回 null', () => {
    expect(parseCardFile('bad.txt', new TextEncoder().encode('not a card'))).toBeNull();
  });
});

describe('expandCardMacros', () => {
  it('展开 char/user 与尖括号宏', () => {
    expect(expandCardMacros('{{char}} 对 {{user}}，<BOT> 与 <USER>', { char: '甲', user: '乙' })).toBe(
      '甲 对 乙，甲 与 乙',
    );
  });
});

describe('compileCard', () => {
  it('编译为 4 个人格文件并生成警告', () => {
    const card = normalizeCardObject(v2Card());
    expect(card).not.toBeNull();
    const result = compileCard(card!, { userName: '阿明' });
    expect(result.files.IDENTITY).toContain('# 测试角色');
    expect(result.files.SOUL).toContain('一位用于测试的角色。');
    expect(result.files.SOUL).toContain('测试角色: 开始测试');
    expect(result.files.AGENTS).toContain('保持简洁。');
    expect(result.warnings).toContain('card-world-book-stored');
    expect(result.warnings).toContain('card-extensions-stored-not-executed');
  });

  it('剥离脚本标签', () => {
    const card = normalizeCardObject({
      ...v2Card(),
      data: { ...v2Card().data, description: '<script>alert(1)</script>安全描述' },
    });
    const result = compileCard(card!);
    expect(result.files.SOUL).toContain('安全描述');
    expect(result.files.SOUL).not.toContain('alert(1)');
  });
});

describe('summarizeCard / cardToJsonText', () => {
  it('统计世界书与开场白', () => {
    const card = normalizeCardObject(v2Card());
    const summary = summarizeCard(card!, 'json');
    expect(summary.hasWorldBook).toBe(true);
    expect(summary.worldBookEntries).toBe(1);
    expect(summary.greetingCount).toBe(3);
  });

  it('导出为 V2 JSON', () => {
    const card = normalizeCardObject(v2Card());
    const text = cardToJsonText(card!);
    expect(JSON.parse(text).spec).toBe('chara_card_v2');
    expect(JSON.parse(text).data.name).toBe('测试角色');
  });
});
