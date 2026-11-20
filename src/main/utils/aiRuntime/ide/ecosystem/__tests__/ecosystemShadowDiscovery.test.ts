/**
 * 生态发现四态遮蔽端到端测试：filter / suppress / equivalent / isSourceDisabled。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discoverEcosystem, invalidateEcosystemDiscoveryCache } from '../ecosystemDiscoveryService';
import { collectEcosystemSources } from '../capabilitySourcesScanCore';
import type { EcosystemScanSource } from '../ecosystemScanCore';

/** 临时工作区根 */
let root = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-eco-shadow-'));
  invalidateEcosystemDiscoveryCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入技能文件（统一名称便于同名冲突） */
async function writeSkill(relPath: string, name: string, description: string): Promise<void> {
  const target = path.join(root, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(
    target,
    `---\nname: ${name}\ndescription: ${description}\n---\nbody`,
    'utf8',
  );
}

/** 用户与项目两个来源 */
function buildSources(): EcosystemScanSource[] {
  return [
    { source: 'user', provider: 'user', skillsRoot: path.join(root, 'user/skills') },
    { source: 'project', provider: 'workspace', skillsRoot: path.join(root, 'project/skills') },
  ];
}

/** 查找指定名称技能 */
function findSkill(
  snapshot: Awaited<ReturnType<typeof discoverEcosystem>>,
  list: 'items' | 'disabled' | 'suppressed',
  name: string,
) {
  return snapshot[list].find((item) => item.kind === 'skill' && item.name === name);
}

describe('discoverEcosystem 四态遮蔽', () => {
  it('filterItem 去重前剔除，低优先级同名项不被遮挡', async () => {
    await writeSkill('user/skills/shadow/SKILL.md', 'ShadowFilter', '用户版');
    await writeSkill('project/skills/shadow/SKILL.md', 'ShadowFilter', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      filterItem: (item) => item.source === 'project',
    });
    expect(findSkill(snapshot, 'items', 'ShadowFilter')?.description).toBe('用户版');
    expect(snapshot.duplicates.find((item) => item.name === 'ShadowFilter')).toBeUndefined();
  });

  it('suppressItem 占用去重键，同名低优先级项被遮挡且自身不存活', async () => {
    await writeSkill('user/skills/shadow/SKILL.md', 'ShadowSuppress', '用户版');
    await writeSkill('project/skills/shadow/SKILL.md', 'ShadowSuppress', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      suppressItem: (item) => item.source === 'project',
    });
    expect(findSkill(snapshot, 'items', 'ShadowSuppress')).toBeUndefined();
    expect(findSkill(snapshot, 'suppressed', 'ShadowSuppress')?.description).toBe('项目版');
    const duplicate = snapshot.duplicates.find((item) => item.name === 'ShadowSuppress');
    expect(duplicate?.dropped.map((item) => item.description)).toEqual(['用户版']);
  });

  it('equivalentItem 跨键等价只保留优先级最高者', async () => {
    await writeSkill('user/skills/shadow/SKILL.md', 'ShadowAliasA', '用户版');
    await writeSkill('project/skills/shadow/SKILL.md', 'ShadowAliasB', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      equivalentItem: (left, right) => left.kind === right.kind,
    });
    expect(findSkill(snapshot, 'items', 'ShadowAliasA')).toBeUndefined();
    expect(findSkill(snapshot, 'items', 'ShadowAliasB')?.description).toBe('项目版');
  });

  it('能力源禁用后来源条目只登记停用，不回流到结果', async () => {
    await writeSkill('user/skills/shadow/SKILL.md', 'ShadowDisabled', '用户版');
    await writeSkill('project/skills/shadow/SKILL.md', 'ShadowDisabled', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      capabilityOverrides: { user: false },
    });
    expect(findSkill(snapshot, 'items', 'ShadowDisabled')?.description).toBe('项目版');
    expect(findSkill(snapshot, 'disabled', 'ShadowDisabled')?.description).toBe('用户版');
    expect(snapshot.duplicates.find((item) => item.name === 'ShadowDisabled')).toBeUndefined();
  });

  it('能力源扫描不回流被禁用来源的条目', async () => {
    await writeSkill('.yuna/skills/shadow/SKILL.md', 'ShadowScan', '项目版');
    const errors: string[] = [];
    const entries = await collectEcosystemSources({
      workspaceRoot: root,
      errors,
      capabilityOverrides: { workspace: false },
    });
    expect(entries.find((entry) => entry.kind === 'skill' && entry.name === 'ShadowScan')).toBeUndefined();
  });
});
