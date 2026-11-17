/**
 * 生态发现 provider 粒度测试：停用来源不占键、同名冲突与启停切换。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createEcosystemScanSources,
  discoverEcosystem,
  invalidateEcosystemDiscoveryCache,
} from '../ecosystemDiscoveryService';
import type { EcosystemScanSource } from '../ecosystemScanCore';

/** 临时工作区根 */
let root = '';

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-provider-'));
  invalidateEcosystemDiscoveryCache();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入技能文件 */
async function writeSkill(relPath: string, description: string): Promise<void> {
  const target = path.join(root, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(
    target,
    `---\nname: Shared\ndescription: ${description}\n---\nbody`,
    'utf8',
  );
}

/** 用户 .yuna 与项目 .claude 两个来源 */
function buildSources(): EcosystemScanSource[] {
  return [
    { source: 'user', provider: 'user', skillsRoot: path.join(root, 'user/skills') },
    { source: 'project', provider: 'claude', skillsRoot: path.join(root, 'project/skills') },
  ];
}

/** 取技能条目 */
function findSkill(
  snapshot: Awaited<ReturnType<typeof discoverEcosystem>>,
  list: 'items' | 'disabled',
) {
  return snapshot[list].find((item) => item.kind === 'skill' && item.name === 'Shared');
}

describe('discoverEcosystem provider 粒度', () => {
  it('内置发现来源覆盖 cursor/opencode 等已登记 provider', () => {
    const sources = createEcosystemScanSources(root);
    const providers = new Set(sources.map((item) => item.provider));
    expect(providers.has('cursor')).toBe(true);
    expect(providers.has('opencode')).toBe(true);
    const opencodeDirs = sources
      .filter((item) => item.provider === 'opencode')
      .map((item) => path.basename(item.skillsRoot ?? ''));
    expect(opencodeDirs).toEqual(expect.arrayContaining(['skill', 'skills']));
  });

  it('同名冲突按 provider 优先级裁决并暴露遮挡项', async () => {
    await writeSkill('user/skills/shared/SKILL.md', '用户版');
    await writeSkill('project/skills/shared/SKILL.md', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
    });
    expect(findSkill(snapshot, 'items')?.provider).toBe('user');
    expect(findSkill(snapshot, 'items')?.description).toBe('用户版');
    const duplicate = snapshot.duplicates.find((item) => item.name === 'Shared');
    expect(duplicate?.dropped.map((item) => item.provider)).toEqual(['claude']);
  });

  it('停用来源被单独登记且不遮挡已启用来源', async () => {
    await writeSkill('user/skills/shared/SKILL.md', '用户版');
    await writeSkill('project/skills/shared/SKILL.md', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      providerOverrides: { claude: false },
    });
    expect(findSkill(snapshot, 'items')?.provider).toBe('user');
    expect(findSkill(snapshot, 'disabled')?.provider).toBe('claude');
    expect(snapshot.duplicates).toEqual([]);
  });

  it('切换停用来源后按新状态重新发现（缓存键随覆盖变化）', async () => {
    await writeSkill('user/skills/shared/SKILL.md', '用户版');
    await writeSkill('project/skills/shared/SKILL.md', '项目版');
    const first = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: buildSources(),
      providerOverrides: { user: false },
    });
    expect(findSkill(first, 'items')?.provider).toBe('claude');
    const second = await discoverEcosystem(root, {
      sourcesOverride: buildSources(),
    });
    expect(findSkill(second, 'items')?.provider).toBe('user');
  });

  it('未知来源保持可见并计入 provider 统计', async () => {
    await writeSkill('project/skills/shared/SKILL.md', '项目版');
    const snapshot = await discoverEcosystem(root, {
      force: true,
      sourcesOverride: [
        { source: 'project', provider: 'mystery', skillsRoot: path.join(root, 'project/skills') },
      ],
    });
    expect(findSkill(snapshot, 'items')?.provider).toBe('mystery');
    expect(snapshot.summary.byProvider.mystery).toBe(1);
  });
});
