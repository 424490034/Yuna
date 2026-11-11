/**
 * personaLorebookCore 单测：归一、匹配、预算、递归、互斥组、计时与深度分发。
 */
import {
  buildLorebookBlock,
  createEmptyLorebookThreadState,
  insertLorebookDepthEntries,
  matchLorebook,
  normalizeLorebook,
  summarizeLorebook,
} from '../personaLorebookCore';
import type {
  LorebookGlobalScanData,
  LorebookScanInput,
  NormalizedLorebook,
} from '../personaLorebookTypes';

/** 空全局扫描数据 */
const EMPTY_GLOBAL: LorebookGlobalScanData = {
  personaDescription: '',
  characterDescription: '',
  characterPersonality: '',
  characterDepthPrompt: '',
  scenario: '',
  creatorNotes: '',
};

/** 构造世界书 */
function makeBook(entries: unknown, extra: Record<string, unknown> = {}): NormalizedLorebook {
  return normalizeLorebook({ entries, ...extra });
}

/** 构造扫描输入 */
function makeInput(
  book: NormalizedLorebook,
  messages: string[],
  overrides: Partial<LorebookScanInput> = {},
): LorebookScanInput {
  return {
    lorebook: book,
    messages,
    globalScanData: EMPTY_GLOBAL,
    charName: '角色',
    userName: '用户',
    turn: 10,
    maxContextTokens: 128_000,
    rng: () => 0,
    ...overrides,
  };
}

describe('normalizeLorebook', () => {
  it('归一数组条目与扩展字段', () => {
    const book = makeBook(
      [
        {
          id: 7,
          keys: ['龙'],
          secondary_keys: ['火'],
          content: '@@activate\n龙焰',
          insertion_order: 12,
          enabled: true,
          selective: true,
          extensions: {
            position: 0,
            depth: 3,
            role: 1,
            probability: 40,
            group: '元素',
            group_override: true,
            sticky: 2,
            cooldown: 3,
            delay_until_recursion: true,
            match_whole_words: true,
          },
        },
      ],
      { scan_depth: 5, token_budget: 800, recursive_scanning: false },
    );
    expect(book.scanDepth).toBe(5);
    expect(book.tokenBudget).toBe(800);
    expect(book.recursive).toBe(false);
    expect(book.entries).toHaveLength(1);
    const entry = book.entries[0];
    expect(entry.uid).toBe('7');
    expect(entry.keys).toEqual(['龙']);
    expect(entry.secondaryKeys).toEqual(['火']);
    expect(entry.content).toBe('龙焰');
    expect(entry.decorators).toEqual(['@@activate']);
    expect(entry.position).toBe(0);
    expect(entry.depth).toBe(3);
    expect(entry.role).toBe('user');
    expect(entry.probability).toBe(40);
    expect(entry.group).toBe('元素');
    expect(entry.groupOverride).toBe(true);
    expect(entry.sticky).toBe(2);
    expect(entry.cooldown).toBe(3);
    expect(entry.delayUntilRecursion).toBe(1);
    expect(entry.matchWholeWords).toBe(true);
  });

  it('归一对象条目与 before_char 位置', () => {
    const book = makeBook({ a: { keys: ['A'], content: '甲', position: 'before_char' } });
    expect(book.entries).toHaveLength(1);
    expect(book.entries[0].uid).toBe('a');
    expect(book.entries[0].position).toBe(0);
    expect(book.recursive).toBe(true);
  });

  it('生成摘要', () => {
    const book = makeBook([{ keys: ['A'], content: '甲' }, { keys: ['B'], content: '乙', enabled: false }]);
    const summary = summarizeLorebook(book);
    expect(summary.entryCount).toBe(2);
    expect(summary.enabledCount).toBe(1);
    expect(summary.entries[0].keys).toEqual(['A']);
  });
});

describe('matchLorebook 匹配', () => {
  it('命中主关键词并遵守扫描深度', () => {
    const book = makeBook([{ keys: ['alpha'], content: 'A' }], { scan_depth: 2 });
    expect(matchLorebook(makeInput(book, ['alpha', 'x', 'y'])).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(book, ['x', 'y', 'alpha'])).matched).toHaveLength(0);
    const deep = makeBook([{ keys: ['alpha'], content: 'A', extensions: { scan_depth: 3 } }], {
      scan_depth: 2,
    });
    expect(matchLorebook(makeInput(deep, ['x', 'y', 'alpha'])).matched).toHaveLength(1);
  });

  it('常量条目无需关键词', () => {
    const book = makeBook([{ keys: [], content: '常量', constant: true }]);
    expect(matchLorebook(makeInput(book, ['无关'])).matched).toHaveLength(1);
  });

  it('装饰器 activate 与 dont_activate', () => {
    const book = makeBook([
      { keys: ['a'], content: '@@activate\n激活' },
      { keys: ['b'], content: '@@dont_activate\n不激活' },
    ]);
    const result = matchLorebook(makeInput(book, ['a b']));
    expect(result.matched.map((item) => item.uid)).toEqual(['0']);
  });

  it('辅助关键词四种逻辑', () => {
    const make = (logic: number): NormalizedLorebook =>
      makeBook([
        {
          keys: ['dragon'],
          secondary_keys: ['fire', 'ice'],
          content: 'x',
          selective: true,
          extensions: { selectiveLogic: logic },
        },
      ]);
    expect(matchLorebook(makeInput(make(0), ['dragon fire'])).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(make(0), ['dragon water'])).matched).toHaveLength(0);
    expect(matchLorebook(makeInput(make(1), ['dragon water'])).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(make(2), ['dragon water'])).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(make(3), ['dragon fire ice'])).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(make(3), ['dragon fire'])).matched).toHaveLength(0);
  });

  it('全词、大小写与正则匹配', () => {
    const whole = makeBook([{ keys: ['cat'], content: 'x', extensions: { match_whole_words: true } }]);
    expect(matchLorebook(makeInput(whole, ['concat'])).matched).toHaveLength(0);
    expect(matchLorebook(makeInput(whole, ['a cat.'])).matched).toHaveLength(1);

    const sensitive = makeBook([{ keys: ['Cat'], content: 'x', extensions: { case_sensitive: true } }]);
    expect(matchLorebook(makeInput(sensitive, ['CAT'])).matched).toHaveLength(0);
    expect(matchLorebook(makeInput(sensitive, ['Cat'])).matched).toHaveLength(1);

    const regex = makeBook([{ keys: ['/dragon\\s+fire/i'], content: 'x' }]);
    expect(matchLorebook(makeInput(regex, ['DRAGON   FIRE'])).matched).toHaveLength(1);
  });

  it('概率低于随机值时跳过', () => {
    const book = makeBook([{ keys: ['a'], content: 'x', extensions: { probability: 50 } }]);
    expect(matchLorebook(makeInput(book, ['a'], { rng: () => 0.4 })).matched).toHaveLength(1);
    expect(matchLorebook(makeInput(book, ['a'], { rng: () => 0.9 })).matched).toHaveLength(0);
  });
});

describe('matchLorebook 预算与递归', () => {
  it('按插入顺序从高到低占用预算并截断', () => {
    const content = 'A'.repeat(40);
    const book = makeBook(
      [
        { keys: ['a'], content, insertion_order: 1 },
        { keys: ['a'], content, insertion_order: 100 },
        { keys: ['a'], content, insertion_order: 50 },
      ],
      { token_budget: 12 },
    );
    const result = matchLorebook(makeInput(book, ['a']));
    expect(result.overflowed).toBe(true);
    expect(result.matched.map((item) => item.uid)).toEqual(['1']);
  });

  it('递归扫描命中二级条目', () => {
    const book = makeBook([
      { keys: ['alpha'], content: 'beta lore' },
      { keys: ['beta'], content: '二级' },
    ]);
    const result = matchLorebook(makeInput(book, ['alpha']));
    expect(result.matched.map((item) => item.uid)).toEqual(['0', '1']);
  });

  it('prevent_recursion 阻止条目进入递归缓冲', () => {
    const book = makeBook([
      { keys: ['alpha'], content: 'beta lore', extensions: { prevent_recursion: true } },
      { keys: ['beta'], content: '二级' },
    ]);
    expect(matchLorebook(makeInput(book, ['alpha'])).matched).toHaveLength(1);
  });

  it('exclude_recursion 阻止条目在递归阶段激活', () => {
    const book = makeBook([
      { keys: ['alpha'], content: 'beta lore' },
      { keys: ['beta'], content: '二级', extensions: { exclude_recursion: true } },
    ]);
    expect(matchLorebook(makeInput(book, ['alpha'])).matched).toHaveLength(1);
  });
});

describe('matchLorebook 互斥组与计时', () => {
  it('group_override 优先胜出', () => {
    const book = makeBook([
      { keys: ['a'], content: '低', insertion_order: 1, extensions: { group: 'g' } },
      { keys: ['a'], content: '高', insertion_order: 10, extensions: { group: 'g', group_override: true } },
    ]);
    expect(matchLorebook(makeInput(book, ['a'])).matched.map((item) => item.uid)).toEqual(['1']);
  });

  it('无优先项时按权重随机', () => {
    const book = makeBook([
      { keys: ['a'], content: '甲', extensions: { group: 'g', group_weight: 1 } },
      { keys: ['a'], content: '乙', extensions: { group: 'g', group_weight: 99 } },
    ]);
    expect(matchLorebook(makeInput(book, ['a'], { rng: () => 0.5 })).matched.map((item) => item.uid)).toEqual(['1']);
  });

  it('sticky 在后续轮次无关键词也激活，结束后进入冷却', () => {
    const book = makeBook([
      { keys: ['alpha'], content: '粘性', extensions: { sticky: 2, cooldown: 3 } },
    ]);
    const first = matchLorebook(makeInput(book, ['alpha'], { turn: 10 }));
    expect(first.matched).toHaveLength(1);
    expect(first.state.sticky['0']).toEqual({ start: 10, end: 12, protected: false });
    expect(first.state.cooldown['0']).toEqual({ start: 10, end: 13, protected: false });

    const second = matchLorebook(
      makeInput(book, ['无关'], { turn: 11, state: first.state }),
    );
    expect(second.matched).toHaveLength(1);

    const third = matchLorebook(
      makeInput(book, ['alpha'], { turn: 13, state: second.state }),
    );
    expect(third.matched).toHaveLength(0);
    expect(third.state.sticky['0']).toBeUndefined();
    expect(third.state.cooldown['0']).toEqual({ start: 13, end: 16, protected: true });
  });

  it('delay 在前 N 轮抑制', () => {
    const book = makeBook([{ keys: ['a'], content: '延迟', extensions: { delay: 5 } }]);
    expect(matchLorebook(makeInput(book, ['a'], { turn: 4 })).matched).toHaveLength(0);
    expect(matchLorebook(makeInput(book, ['a'], { turn: 5 })).matched).toHaveLength(1);
  });
});

describe('位置分发与深度插入', () => {
  it('atDepth 的 user 条目进入深度，system 条目进入轮次块', () => {
    const book = makeBook([
      { keys: ['a'], content: '深度用户', extensions: { position: 4, depth: 2, role: 1 } },
      { keys: ['a'], content: '深度系统', extensions: { position: 4, depth: 2, role: 0 } },
    ]);
    const result = matchLorebook(makeInput(book, ['a']));
    expect(result.blockText).toContain('深度系统');
    expect(result.blockText).not.toContain('深度用户');
    expect(result.depthEntries).toEqual([{ depth: 2, role: 'user', content: '深度用户' }]);
  });

  it('轮次块按位置与顺序排序', () => {
    const book = makeBook([
      { keys: ['a'], content: '后2', insertion_order: 2, extensions: { position: 1 } },
      { keys: ['a'], content: '前1', insertion_order: 1, extensions: { position: 0 } },
      { keys: ['a'], content: '后1', insertion_order: 1, extensions: { position: 1 } },
    ]);
    const block = buildLorebookBlock(matchLorebook(makeInput(book, ['a'])).matched);
    expect(block?.indexOf('前1')).toBeLessThan(block?.indexOf('后1') ?? -1);
    expect(block?.indexOf('后1')).toBeLessThan(block?.indexOf('后2') ?? -1);
  });

  it('按深度插入历史并支持追加到末尾', () => {
    const history = [
      { role: 'user' as const, content: 'u1' },
      { role: 'assistant' as const, content: 'a1' },
      { role: 'user' as const, content: 'u2' },
      { role: 'assistant' as const, content: 'a2' },
    ];
    const inserted = insertLorebookDepthEntries(history, [
      { depth: 2, role: 'user', content: '注入' },
    ]);
    expect(inserted.map((item) => item.content)).toEqual(['u1', 'a1', '注入', 'u2', 'a2']);
    const appended = insertLorebookDepthEntries(history, [
      { depth: 0, role: 'assistant', content: '末尾' },
    ]);
    expect(appended[appended.length - 1].content).toBe('末尾');
  });

  it('空状态可复用', () => {
    expect(createEmptyLorebookThreadState(3).turn).toBe(3);
  });
});
