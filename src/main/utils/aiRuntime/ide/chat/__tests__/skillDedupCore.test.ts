/**
 * @jest-environment node
 */
// info skillDedupCore：会话内技能正文注入去重状态（线程级指纹 + 注入轮记录）
import {
  checkSkillBodyInjection,
  forgetThreadSkillBodyInjections,
} from '../skillDedupCore';

/** 统一指纹构造（mtime/size 元组的最简形状） */
const fp = (mtimeMs: number, size: number) => ({ mtimeMs, size });

describe('checkSkillBodyInjection 首次注入', () => {
  it('新线程新文件：不判重并记录注入轮', () => {
    const result = checkSkillBodyInjection('t1', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 1);
    expect(result.duplicate).toBe(false);
    expect(result.injectedTurn).toBe(1);
  });

  it('同线程同文件同版本：判重并回报首次注入轮', () => {
    checkSkillBodyInjection('t2', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 3);
    const again = checkSkillBodyInjection('t2', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 7);
    expect(again.duplicate).toBe(true);
    expect(again.injectedTurn).toBe(3);
  });

  it('同文件版本变化（mtime/size 不同）：视为新版本重新注入', () => {
    checkSkillBodyInjection('t3', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 1);
    const next = checkSkillBodyInjection('t3', 'D:/ws/.yuna/skills/a/SKILL.md', fp(200, 12), 4);
    expect(next.duplicate).toBe(false);
    expect(next.injectedTurn).toBe(4);
    // info 新版本注入后再次同版本触发按新轮回执
    const again = checkSkillBodyInjection('t3', 'D:/ws/.yuna/skills/a/SKILL.md', fp(200, 12), 9);
    expect(again.duplicate).toBe(true);
    expect(again.injectedTurn).toBe(4);
  });

  it('线程隔离：另一线程同文件首注入不判重', () => {
    checkSkillBodyInjection('t4', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 2);
    const other = checkSkillBodyInjection('t5', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 5);
    expect(other.duplicate).toBe(false);
    expect(other.injectedTurn).toBe(5);
  });
});

describe('forgetThreadSkillBodyInjections 线程清理', () => {
  it('清理后同线程同版本重新注入不判重', () => {
    checkSkillBodyInjection('t6', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 1);
    forgetThreadSkillBodyInjections('t6');
    const again = checkSkillBodyInjection('t6', 'D:/ws/.yuna/skills/a/SKILL.md', fp(100, 10), 6);
    expect(again.duplicate).toBe(false);
    expect(again.injectedTurn).toBe(6);
  });

  it('清理未知线程幂等不抛', () => {
    expect(() => forgetThreadSkillBodyInjections('no-such-thread')).not.toThrow();
  });
});
