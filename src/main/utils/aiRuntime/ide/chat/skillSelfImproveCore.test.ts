/**
 * skillSelfImproveCore.test — 技能自我改进统计纯函数与 IO 测试
 * 基准：原版 skillSelfImprove（uses_count 自增 / last_used / success_rate EMA α=0.2）
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  bumpSkillUseCount,
  updateSkillSuccessRate,
  mergeSkillUsageStats,
  recordSkillUsage,
} from './skillSelfImproveCore';

describe('bumpSkillUseCount', () => {
  it('自增 uses_count 并更新 last_used', () => {
    const before = Date.now();
    const next = bumpSkillUseCount({ uses_count: 3, last_used: null, success_rate: 1 });
    expect(next.uses_count).toBe(4);
    expect(next.last_used).not.toBeNull();
    expect(new Date(next.last_used as string).getTime()).toBeGreaterThanOrEqual(before);
  });

  it('缺省统计从 0 起步', () => {
    const next = bumpSkillUseCount(undefined);
    expect(next.uses_count).toBe(1);
  });
});

describe('updateSkillSuccessRate（EMA α=0.2）', () => {
  it('成功一次：1.0 → 1.0', () => {
    expect(updateSkillSuccessRate(1, true)).toBe(1);
  });

  it('失败一次：1.0 → 0.8', () => {
    expect(updateSkillSuccessRate(1, false)).toBe(0.8);
  });

  it('连续失败：0.8 → 0.64', () => {
    expect(updateSkillSuccessRate(0.8, false)).toBe(0.64);
  });

  it('缺省初值 1.0', () => {
    expect(updateSkillSuccessRate(undefined, false)).toBe(0.8);
  });
});

describe('mergeSkillUsageStats', () => {
  it('合并保留 existing 统计（修复清零问题）', () => {
    const merged = mergeSkillUsageStats(
      { uses_count: 7, last_used: '2026-01-01T00:00:00.000Z', success_rate: 0.9 },
      { uses_count: 0, last_used: null, success_rate: 1 },
    );
    expect(merged.uses_count).toBe(7);
    expect(merged.last_used).toBe('2026-01-01T00:00:00.000Z');
    expect(merged.success_rate).toBe(0.9);
  });

  it('existing 缺失时取 incoming', () => {
    const merged = mergeSkillUsageStats(undefined, {
      uses_count: 2,
      last_used: null,
      success_rate: 1,
    });
    expect(merged.uses_count).toBe(2);
  });
});

describe('recordSkillUsage（IO）', () => {
  it('写回 SKILL.md frontmatter 统计', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-stat-'));
    const skillDir = path.join(ws, '.yuna', 'skills', 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      ['---', 'name: alpha', 'uses_count: 1', 'last_used: null', 'success_rate: 1', '---', '', 'body'].join('\n'),
      'utf8',
    );

    await recordSkillUsage(path.join(ws, '.yuna', 'skills'), 'alpha');

    const raw = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
    expect(raw).toContain('uses_count: 2');
    expect(raw).not.toContain('last_used: null');
  });

  it('文件缺失时静默', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-stat-'));
    await expect(recordSkillUsage(path.join(ws, '.yuna', 'skills'), 'ghost')).resolves.toBeUndefined();
  });
});
