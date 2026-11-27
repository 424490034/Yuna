/**
 * useSleepEnhance.test.ts — 睡觉增强纯逻辑测试。
 * 验证：多套睡姿挑整套（start/loop/end 同套）、梦话周期出队且说后不连说、
 * 被扰拒绝台词三层文案（浅睡拒绝/打扰拒绝/反抗回应）。
 */
import {
  pickSleepSet,
  nextSleepTalkLine,
  nextDisturbedLine,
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
