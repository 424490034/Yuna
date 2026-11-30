import {
  animationWeights,
  balanceTierIndex,
  BUILTIN_PACKS,
  DEFAULT_ANIMATIONS,
  mergeAnimations,
  resolveAnimationWeights,
} from '../animationConfig';
import type { PetAnimations } from '../animationConfig';

/** 构造一份最小默认清单（用于合并语义测试） */
const makeDefaults = (): PetAnimations => ({
  idle: ['idle-a', 'idle-b'],
  turn: [],
  drag: ['drag-a'],
  clicks: ['click-a'],
  moves: {
    default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
    actions: ['move-a'],
  },
  categories: [{ key: 'work', items: ['work-a'] }],
  events: { balance: ['b1', 'b2'], whisper: ['w1'], workStatus: [['s1'], ['s2']] },
  sleep: [{ start: ['s-in'], loop: ['s-loop'], end: ['s-out'] }],
});

describe('mergeAnimations 顶层字段整段替换语义', () => {
  it('用户未提供覆盖时完整回落默认清单', () => {
    const defaults = makeDefaults();
    const merged = mergeAnimations(defaults);
    expect(merged).toEqual(defaults);
  });

  it('用户提供的顶层字段整段替换默认值（不含默认项残留）', () => {
    const merged = mergeAnimations(makeDefaults(), { idle: ['user-idle'] });
    expect(merged.idle).toEqual(['user-idle']);
    expect(merged.idle).not.toContain('idle-a');
  });

  it('用户未提供的顶层字段回落默认（嵌套段不被部分覆盖污染）', () => {
    const merged = mergeAnimations(makeDefaults(), { idle: ['user-idle'] });
    expect(merged.drag).toEqual(['drag-a']);
    expect(merged.moves.default).toEqual({
      minDist: 60,
      maxDist: 240,
      margin: 20,
      leadSec: 2,
      tailSec: 2,
    });
    expect(merged.events.workStatus).toEqual([['s1'], ['s2']]);
  });

  it('默认清单带 sleep、用户未给 sleep 时回落默认 sleep', () => {
    const merged = mergeAnimations(makeDefaults(), { clicks: ['user-click'] });
    expect(merged.sleep).toEqual([{ start: ['s-in'], loop: ['s-loop'], end: ['s-out'] }]);
  });

  it('默认清单无 sleep 时保持 undefined', () => {
    const noSleep: PetAnimations = { ...makeDefaults(), sleep: undefined };
    const merged = mergeAnimations(noSleep, { idle: ['x'] });
    expect(merged.sleep).toBeUndefined();
  });

  it('用户 categories 整段替换（不与默认分类拼接）', () => {
    const merged = mergeAnimations(makeDefaults(), {
      categories: [{ key: 'feed', items: ['f1'] }],
    });
    expect(merged.categories).toEqual([{ key: 'feed', items: ['f1'] }]);
  });

  it('sleepPhrases 顶层字段整段替换（pack 条目级台词池覆盖来源）', () => {
    /** 用户覆盖池 */
    const phrases = { sleepTalk: ['包梦话'], disturbed: ['包拒绝'], angryWake: ['包愤怒'] };
    const merged = mergeAnimations(makeDefaults(), { sleepPhrases: phrases });
    expect(merged.sleepPhrases).toEqual(phrases);
  });

  it('用户未提供 sleepPhrases 时回落默认（默认清单缺省即 undefined）', () => {
    const merged = mergeAnimations(makeDefaults(), { idle: ['x'] });
    expect(merged.sleepPhrases).toBeUndefined();
  });
});

describe('balanceTierIndex 分档公式', () => {
  it('常规 20% 分段：p=0/19 归第 0 档，p=20/39 归第 1 档，p=99 归第 4 档', () => {
    expect(balanceTierIndex(0)).toBe(0);
    expect(balanceTierIndex(19)).toBe(0);
    expect(balanceTierIndex(20)).toBe(1);
    expect(balanceTierIndex(39)).toBe(1);
    expect(balanceTierIndex(99)).toBe(4);
  });

  it('p=100 归第 5 档（第 6 档）', () => {
    expect(balanceTierIndex(100)).toBe(5);
  });

  it('p 超出范围夹取 0-100 后再分档，防止越界', () => {
    expect(balanceTierIndex(-5)).toBe(0);
    expect(balanceTierIndex(150)).toBe(5);
    expect(balanceTierIndex(200)).toBe(5);
  });
});

describe('animationWeights 权重常量', () => {
  it('默认权重 idle:10 turn:5 move:5', () => {
    expect(animationWeights).toEqual({ idle: 10, turn: 5, move: 5 });
  });

  it('fixedEnabled 实例 turn/move 权重按 0', () => {
    expect(resolveAnimationWeights(true)).toEqual({ idle: 10, turn: 0, move: 0 });
    expect(resolveAnimationWeights(false)).toEqual({ idle: 10, turn: 5, move: 5 });
  });
});

describe('内置 pack 清单', () => {
  it('BUILTIN_PACKS 含 main/whale/orb 三个内置种类', () => {
    expect(Object.keys(BUILTIN_PACKS).sort()).toEqual(['main', 'orb', 'whale']);
  });

  it('main 即默认动画清单', () => {
    expect(BUILTIN_PACKS.main).toEqual(DEFAULT_ANIMATIONS);
  });

  it('main 默认清单保留既有动画名与归属池', () => {
    const main = BUILTIN_PACKS.main;
    // 待机池含基底与原待机小剧场
    expect(main.idle).toContain('待机呼吸休闲');
    expect(main.idle).toContain('东张西望');
    // 拖拽/点击/移动池
    expect(main.drag).toContain('被鼠标拖拽悬空反馈');
    expect(main.clicks).toContain('点击回应 - 开心跃动');
    expect(main.moves.actions).toEqual(expect.arrayContaining(['原地漂浮踏步', '螃蟹走路']));
    // 分类池
    const keys = main.categories.map((category) => category.key);
    expect(keys).toEqual(expect.arrayContaining(['feed', 'time', 'pat', 'work', 'work-break']));
    const work = main.categories.find((category) => category.key === 'work');
    expect(work?.items).toEqual(expect.arrayContaining(['认真工作', '工作摸鱼']));
    // 事件池
    expect(main.events.balance.length).toBeGreaterThan(0);
    expect(main.events.whisper.length).toBeGreaterThanOrEqual(3);
    expect(main.events.workStatus).toHaveLength(6);
    // 睡觉套（多套睡姿，首套保留既有三段名）
    expect(main.sleep?.[0]).toEqual({
      start: ['睡觉第一段'],
      loop: ['睡觉第二段'],
      end: ['睡觉第三段'],
    });
    expect((main.sleep?.length ?? 0)).toBeGreaterThan(1);
  });

  it('whale/orb 空缺池给空数组，sleep 缺省 undefined', () => {
    [BUILTIN_PACKS.whale, BUILTIN_PACKS.orb].forEach((pack) => {
      expect(pack.idle).toEqual([]);
      expect(pack.turn).toEqual([]);
      expect(pack.drag).toEqual([]);
      expect(pack.clicks).toEqual([]);
      expect(pack.moves.actions).toEqual([]);
      expect(pack.categories).toEqual([]);
      expect(pack.events.balance).toEqual([]);
      expect(pack.events.whisper).toEqual([]);
      expect(pack.events.workStatus).toEqual([]);
      expect(pack.sleep).toBeUndefined();
    });
  });

  it('whale/orb 移动参数复用 main 的默认配置', () => {
    expect(BUILTIN_PACKS.whale.moves.default).toEqual(BUILTIN_PACKS.main.moves.default);
    expect(BUILTIN_PACKS.orb.moves.default).toEqual(BUILTIN_PACKS.main.moves.default);
  });
});
