/**
 * useSleepEnhance.test.ts — 睡觉增强纯逻辑测试。
 * 验证：多套睡姿挑整套（start/loop/end 同套）、梦话周期出队且说后不连说、
 * 被扰拒绝台词三层递进（浅睡拒绝/打扰拒绝/反抗回应）、
 * 三层文案来源合并（默认层 → pack 条目级 → 实例级覆盖）。
 */
import {
  mergeSleepPhraseOverrides,
  nextSleepTalkLine,
  nextDisturbedLine,
  nextAngryWakeLine,
  pickSleepSet,
  SLEEP_TALK_PHRASES,
  DISTURB_REJECT_PHRASES,
  ANGRY_WAKE_PHRASES,
} from '../useSleepEnhance';

/** 双套睡姿测试夹具 */
const SETS = [
  { start: ['睡一入'], loop: ['睡一环'], end: ['睡一醒'] },
  { start: ['睡二入'], loop: ['睡二环'], end: ['睡二醒'] },
];

describe('睡觉多套挑整套', () => {
  it('随机命中某套后三段均来自同一套', () => {
    for (let i = 0; i < 20; i++) {
      /** 随机挑选结果（夹具非空必有值；null 即守卫失败） */
      const picked = pickSleepSet(SETS);
      if (!picked) {
        throw new Error('夹具非空时 pickSleepSet 不应返回 null');
      }
      /** 同套匹配（start/loop/end 前缀一致） */
      const sameSet = SETS.find(
        (s) => s.start[0] === picked.start && s.loop[0] === picked.loop && s.end[0] === picked.end,
      );
      expect(sameSet).toBeTruthy();
    }
  });

  it('空套数组回退 null（不支持睡觉）', () => {
    expect(pickSleepSet([])).toBeNull();
  });

  it('单套恒选该套', () => {
    const single = [{ start: ['唯一入'], loop: ['唯一环'], end: ['唯一醒'] }];
    expect(pickSleepSet(single)).toEqual({
      start: '唯一入',
      loop: '唯一环',
      end: '唯一醒',
    });
  });
});

describe('梦话 60s 周期', () => {
  it('台词池非空且逐次取值不固定为同一条（多词条轮换）', () => {
    expect(SLEEP_TALK_PHRASES.length).toBeGreaterThanOrEqual(3);
    /** 连续取 5 次的取值集合 */
    const values = new Set<string>();
    for (let i = 0; i < 5; i++) {
      values.add(nextSleepTalkLine());
    }
    expect(values.size).toBeGreaterThan(1);
  });

  it('被扰拒绝台词三层结构齐备', () => {
    expect(DISTURB_REJECT_PHRASES.length).toBeGreaterThanOrEqual(3);
    expect(ANGRY_WAKE_PHRASES.length).toBeGreaterThanOrEqual(3);
    /** 三次拒绝逐级升级取值均落在池内 */
    const a = nextDisturbedLine();
    const b = nextDisturbedLine();
    const c = nextDisturbedLine();
    expect(DISTURB_REJECT_PHRASES).toContain(a);
    expect(DISTURB_REJECT_PHRASES).toContain(b);
    expect(DISTURB_REJECT_PHRASES).toContain(c);
  });
});

describe('三层文案来源合并（默认层 → pack 层 → 实例层）', () => {
  /** pack/实例层测试夹具 */
  const PACK_POOL = ['包梦话甲', '包梦话乙', '包拒绝甲', '包拒绝乙', '包拒绝丙', '包反抗甲', '包愤怒乙', '包愤怒丙'];
  const INSTANCE_POOL = ['例梦话甲', '例梦话乙', '例拒绝甲', '例拒绝乙', '例拒绝丙', '例反抗甲', '例愤怒乙', '例愤怒丙'];

  it('两层均未注入时回落默认层台词', () => {
    const merged = mergeSleepPhraseOverrides(null, null);
    expect(merged.sleepTalk).toEqual(SLEEP_TALK_PHRASES);
    expect(merged.disturbed).toEqual(DISTURB_REJECT_PHRASES);
    expect(merged.angryWake).toEqual(ANGRY_WAKE_PHRASES);
  });

  it('pack 层覆盖生效（实例层缺省时取 pack）', () => {
    /** pack 层夹具（三池齐备） */
    const pack = {
      sleepTalk: PACK_POOL.slice(0, 2),
      disturbed: PACK_POOL.slice(2, 5),
      angryWake: PACK_POOL.slice(5, 8),
    };
    const merged = mergeSleepPhraseOverrides(pack, null);
    expect(merged.sleepTalk).toEqual(pack.sleepTalk);
    expect(merged.disturbed).toEqual(pack.disturbed);
    expect(merged.angryWake).toEqual(pack.angryWake);
  });

  it('实例层优先级最高（逐池顶替 pack 层）', () => {
    /** pack 层夹具 */
    const pack = {
      sleepTalk: PACK_POOL.slice(0, 2),
      disturbed: PACK_POOL.slice(2, 5),
      angryWake: PACK_POOL.slice(5, 8),
    };
    /** 实例层仅覆盖梦话与愤怒唤醒（拒绝池缺省回落 pack 层） */
    const instance = {
      sleepTalk: INSTANCE_POOL.slice(0, 2),
      angryWake: INSTANCE_POOL.slice(5, 8),
    };
    const merged = mergeSleepPhraseOverrides(pack, instance);
    expect(merged.sleepTalk).toEqual(instance.sleepTalk);
    expect(merged.disturbed).toEqual(pack.disturbed);
    expect(merged.angryWake).toEqual(instance.angryWake);
  });

  it('空数组视同未覆盖（空实例层回落 pack 层）', () => {
    /** pack 层夹具 */
    const pack = { sleepTalk: PACK_POOL.slice(0, 2) };
    const merged = mergeSleepPhraseOverrides(pack, { sleepTalk: [] });
    expect(merged.sleepTalk).toEqual(pack.sleepTalk);
  });

  it('取句函数消费合并层（覆盖池命中、默认池回退）', () => {
    /** 覆盖池（单词条固定取值） */
    const talk = ['覆盖梦话'];
    const angry = ['覆盖愤怒'];
    expect(nextSleepTalkLine(talk)).toBe('覆盖梦话');
    expect(nextAngryWakeLine(angry)).toBe('覆盖愤怒');
    // info 未传池回退默认层
    expect(SLEEP_TALK_PHRASES).toContain(nextSleepTalkLine());
    expect(ANGRY_WAKE_PHRASES).toContain(nextAngryWakeLine());
  });

  it('被扰递进选层消费合并层（第 1 次取层首段、第 3 次取反抗段）', () => {
    /** 合并层夹具（6 词条对应三层各 2 条） */
    const pool = ['浅睡甲', '浅睡乙', '拒绝甲', '拒绝乙', '反抗甲', '反抗乙'];
    expect(nextDisturbedLine(1, pool)).toMatch(/浅睡[甲乙]/);
    expect(nextDisturbedLine(2, pool)).toMatch(/拒绝[甲乙]/);
    expect(nextDisturbedLine(3, pool)).toMatch(/反抗[甲乙]/);
  });
});
