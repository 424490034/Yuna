/**
 * advisorLoaders 单测 — 名册与项目上下文文件加载
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { loadAdvisorContextFiles } from '../advisorContextLoader';
import { loadAdvisorRoster, mergeAdvisorRosters } from '../advisorRosterLoader';
import { EMPTY_ROSTER_POLICY, type AdvisorRoster } from '../advisorRosterCore';

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'yuna-advisor-'));
}

describe('loadAdvisorRoster', () => {
  it('读取项目名册，项目条目覆盖用户同名条目', async () => {
    const root = await makeTempDir();
    const home = await makeTempDir();
    try {
      await mkdir(path.join(home, '.yuna'), { recursive: true });
      await mkdir(path.join(root, '.yuna'), { recursive: true });
      await writeFile(
        path.join(home, '.yuna', 'advisor.yml'),
        'instructions: 用户级\nadvisors:\n  - name: reviewer\n    model: user-model\n',
        'utf8',
      );
      await writeFile(
        path.join(root, '.yuna', 'advisor.yml'),
        'instructions: 项目级\nadvisors:\n  - name: reviewer\n    model: project-model\n  - name: extra\n',
        'utf8',
      );
      const roster = await loadAdvisorRoster(root, { homeDir: home });
      expect(roster.advisors.map((entry) => entry.name).sort()).toEqual(['extra', 'reviewer']);
      expect(roster.advisors.find((entry) => entry.name === 'reviewer')?.model).toBe('project-model');
      expect(roster.instructions).toContain('用户级');
      expect(roster.instructions).toContain('项目级');
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(home, { recursive: true, force: true });
    }
  });

  it('文件缺失返回空名册', async () => {
    const root = await makeTempDir();
    const home = await makeTempDir();
    try {
      const roster = await loadAdvisorRoster(root, { homeDir: home });
      expect(roster).toEqual({
        instructions: '',
        advisors: [],
        warnings: [],
        policy: EMPTY_ROSTER_POLICY,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('mergeAdvisorRosters', () => {
  it('同名后者覆盖且告警累计', () => {
    const base: AdvisorRoster = {
      instructions: 'A',
      advisors: [{ name: 'r', model: 'm1', tools: [], reviewMode: '', reviewInterval: null, instructions: '' }],
      warnings: ['w1'],
      policy: EMPTY_ROSTER_POLICY,
    };
    const next: AdvisorRoster = {
      instructions: 'B',
      advisors: [{ name: 'R', model: 'm2', tools: ['read'], reviewMode: 'turn', reviewInterval: 1, instructions: 'x' }],
      warnings: ['w2'],
      policy: {
        ...EMPTY_ROSTER_POLICY,
        enabled: true,
        autoUpgrade: { ...EMPTY_ROSTER_POLICY.autoUpgrade, minChangedLines: 500 },
      },
    };
    const merged = mergeAdvisorRosters(base, next);
    expect(merged.advisors).toHaveLength(1);
    expect(merged.advisors[0].model).toBe('m2');
    expect(merged.instructions).toBe('A\n\nB');
    expect(merged.warnings).toEqual(['w1', 'w2']);
    expect(merged.policy.enabled).toBe(true);
    expect(merged.policy.autoUpgrade.minChangedLines).toBe(500);
  });
});

describe('loadAdvisorContextFiles', () => {
  it('读取根规则与 rules 目录 Markdown', async () => {
    const root = await makeTempDir();
    try {
      await writeFile(path.join(root, 'AGENTS.md'), '根规则', 'utf8');
      await mkdir(path.join(root, '.yuna', 'rules', 'nested'), { recursive: true });
      await writeFile(path.join(root, '.yuna', 'rules', 'a.md'), '规则A', 'utf8');
      await writeFile(path.join(root, '.yuna', 'rules', 'nested', 'b.md'), '规则B', 'utf8');
      await writeFile(path.join(root, '.yuna', 'rules', 'ignore.txt'), '忽略', 'utf8');
      const files = await loadAdvisorContextFiles(root);
      const paths = files.map((file) => file.path);
      expect(paths).toContain('AGENTS.md');
      expect(paths).toContain('.yuna/rules/a.md');
      expect(paths).toContain('.yuna/rules/nested/b.md');
      expect(paths).not.toContain('.yuna/rules/ignore.txt');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
