/**
 * 技能会话公告核心测试：增量公告、隐藏技能排除与索引前缀冻结。
 */
import type { AgentPrepSkill } from '../agentMessagePrepCore';
import {
  resolveSkillSessionNotice,
  resolveStableSkillsIndexBlock,
} from '../skillSessionNoticeCore';

/** 构造技能 */
function skill(
  slug: string,
  description: string,
  hide?: boolean,
): AgentPrepSkill {
  return { slug, content: slug, description, ...(hide ? { hide: true } : {}) };
}

describe('resolveSkillSessionNotice', () => {
  it('首次调用只建立基线，不产生公告', () => {
    const result = resolveSkillSessionNotice({
      skills: [skill('alpha', '甲'), skill('beta', '乙')],
    });
    expect(result.notice).toBeNull();
    expect(result.state.known).toEqual({ alpha: '甲', beta: '乙' });
  });

  it('新增技能产生新增公告', () => {
    const first = resolveSkillSessionNotice({ skills: [skill('alpha', '甲')] });
    const next = resolveSkillSessionNotice({
      state: first.state,
      skills: [skill('alpha', '甲'), skill('beta', '乙')],
    });
    expect(next.notice).toContain('新增');
    expect(next.notice).toContain('beta');
    expect(next.state.known).toEqual({ alpha: '甲', beta: '乙' });
  });

  it('描述变化产生更新公告，且不重复公告未变化项', () => {
    const first = resolveSkillSessionNotice({
      skills: [skill('alpha', '甲'), skill('beta', '乙')],
    });
    const next = resolveSkillSessionNotice({
      state: first.state,
      skills: [skill('alpha', '甲改'), skill('beta', '乙')],
    });
    expect(next.notice).toContain('更新');
    expect(next.notice).toContain('alpha');
    expect(next.notice).not.toContain('beta');
    const stable = resolveSkillSessionNotice({
      state: next.state,
      skills: [skill('alpha', '甲改'), skill('beta', '乙')],
    });
    expect(stable.notice).toBeNull();
  });

  it('技能移除产生移除公告', () => {
    const first = resolveSkillSessionNotice({
      skills: [skill('alpha', '甲'), skill('beta', '乙')],
    });
    const next = resolveSkillSessionNotice({
      state: first.state,
      skills: [skill('alpha', '甲')],
    });
    expect(next.notice).toContain('移除');
    expect(next.notice).toContain('beta');
  });

  it('隐藏技能不进入基线也不触发公告（manual-only 不自动注入）', () => {
    const first = resolveSkillSessionNotice({
      skills: [skill('alpha', '甲'), skill('manual', '手动', true)],
    });
    expect(first.state.known).toEqual({ alpha: '甲' });
    const next = resolveSkillSessionNotice({
      state: first.state,
      skills: [skill('alpha', '甲'), skill('manual', '手动已改', true)],
    });
    expect(next.notice).toBeNull();
  });
});

describe('resolveStableSkillsIndexBlock', () => {
  it('首次调用记录基线，之后描述变化不重写索引前缀', () => {
    const first = resolveStableSkillsIndexBlock(undefined, '旧索引');
    expect(first.block).toBe('旧索引');
    const next = resolveStableSkillsIndexBlock(first.state, '新索引');
    expect(next.block).toBe('旧索引');
  });

  it('空基线多次读取保持空字节', () => {
    const state = { block: null };
    expect(resolveStableSkillsIndexBlock(state, '任意').block).toBeNull();
  });
});
