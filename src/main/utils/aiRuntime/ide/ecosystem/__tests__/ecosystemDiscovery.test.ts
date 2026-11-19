/**
 * 生态扫描与发现服务单测。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dedupeEcosystemItems, scanEcosystem } from '../ecosystemScanCore';
import { discoverEcosystem, invalidateEcosystemDiscoveryCache } from '../ecosystemDiscoveryService';

/** 临时目录句柄 */
let root = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-eco-'));
  invalidateEcosystemDiscoveryCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入文件（自动创建父目录） */
async function writeFile(relPath: string, content: string): Promise<string> {
  const target = path.join(root, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
  return target;
}

describe('scanEcosystem', () => {
  it('扫描技能、命令与代理并读取 frontmatter', async () => {
    await writeFile('.yuna/skills/alpha/SKILL.md', '---\nname: Alpha\ndescription: 技能甲\n---\nbody');
    await writeFile('.yuna/commands/deploy.md', '---\nname: Deploy\ndescription: 部署\n---\nrun');
    await writeFile('.yuna/agents/reviewer.md', '---\nname: Reviewer\n---\nreview');
    const result = scanEcosystem([
      { source: 'project', skillsRoot: path.join(root, '.yuna/skills'), commandsRoot: path.join(root, '.yuna/commands'), agentsRoot: path.join(root, '.yuna/agents') },
    ]);
    expect(result.items.map((item) => `${item.kind}:${item.name}`).sort()).toEqual([
      'agent:Reviewer',
      'command:Deploy',
      'skill:Alpha',
    ]);
    expect(result.items.find((item) => item.kind === 'skill')?.description).toBe('技能甲');
  });

  it('同名按项目优先并记录被覆盖项', async () => {
    const projectSkill = await writeFile('project/skills/alpha/SKILL.md', '---\nname: Alpha\n---\n');
    await writeFile('user/skills/alpha/SKILL.md', '---\nname: Alpha\n---\n');
    const result = scanEcosystem([
      { source: 'user', skillsRoot: path.join(root, 'user/skills') },
      { source: 'project', skillsRoot: path.join(root, 'project/skills') },
    ]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].source).toBe('project');
    expect(result.items[0].path).toBe(path.dirname(projectSkill));
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0].dropped).toHaveLength(1);
  });

  it('缺失目录与空技能目录不抛错', () => {
    const result = scanEcosystem([
      { source: 'project', skillsRoot: path.join(root, 'missing'), commandsRoot: path.join(root, 'missing-cmds') },
    ]);
    expect(result.items).toEqual([]);
    expect(result.duplicates).toEqual([]);
  });

  it('dedupeEcosystemItems 保留展示字段', () => {
    const merged = dedupeEcosystemItems([
      { kind: 'command', name: 'deploy', source: 'user', path: '/u', description: '用户版' },
      { kind: 'command', name: 'deploy', source: 'project', path: '/p', description: '项目版' },
    ]);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0].description).toBe('项目版');
  });
});

describe('discoverEcosystem', () => {
  it('汇总磁盘来源与内置条目并生成统计', async () => {
    await writeFile('.yuna/skills/alpha/SKILL.md', '---\nname: Alpha\n---\n');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: [
        { source: 'project', skillsRoot: path.join(root, '.yuna/skills') },
      ],
    });
    expect(snapshot.items.some((item) => item.kind === 'skill' && item.name === 'Alpha')).toBe(true);
    expect(snapshot.items.some((item) => item.source === 'builtin' && item.name === 'compact')).toBe(true);
    expect(snapshot.summary.total).toBe(snapshot.items.length);
    expect(snapshot.summary.bySource.builtin).toBeGreaterThan(0);
  });

  it('隐藏技能占同名键但不注入，低优先级同名来源被遮挡', async () => {
    await writeFile('project/skills/shared/SKILL.md', '---\nname: Shared\nhide: true\n---\n');
    await writeFile('user/skills/shared/SKILL.md', '---\nname: Shared\n---\n');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: [
        { source: 'user', provider: 'user', skillsRoot: path.join(root, 'user/skills') },
        { source: 'project', provider: 'workspace', skillsRoot: path.join(root, 'project/skills') },
      ],
    });
    expect(snapshot.items.some((item) => item.name === 'Shared')).toBe(false);
    expect(snapshot.suppressed.map((item) => item.source)).toContain('project');
  });

  it('能力源整体关闭落到 filtered 态且不占同名键', async () => {
    await writeFile('commands/deploy.md', '---\nname: Deploy\n---\nrun');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: [
        { source: 'project', commandsRoot: path.join(root, 'commands') },
      ],
      capabilityOverrides: { workspace: false },
    });
    expect(snapshot.items.some((item) => item.kind === 'command' && item.name === 'Deploy')).toBe(false);
    expect(snapshot.filtered.some((item) => item.kind === 'command' && item.name === 'Deploy')).toBe(true);
  });

  it('同工作区重复调用命中缓存，强制刷新重新扫描', async () => {
    const first = await discoverEcosystem(root, { force: true, sourcesOverride: [] });
    const cached = await discoverEcosystem(root, { sourcesOverride: [] });
    expect(cached.scannedAt).toBe(first.scannedAt);
    const refreshed = await discoverEcosystem(root, { force: true, sourcesOverride: [] });
    expect(refreshed.scannedAt).toBeGreaterThanOrEqual(first.scannedAt);
  });
});
