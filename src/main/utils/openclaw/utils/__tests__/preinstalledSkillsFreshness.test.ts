// 预装技能产物新鲜度判定与自动重建的单元测试
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@jest/globals';
import {
  computeSkillsInputFingerprint,
  evaluatePreinstalledOutput,
  resolvePreinstalledSkillsLayout,
  syncPreinstalledSkillsIfStale,
  type PreinstalledSkillsLayout,
} from '../preinstalledSkillsFreshness';

const tempDirs: string[] = [];

// 创建临时仓库根目录，测试结束后统一清理
async function createTempRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'yuna-preinstalled-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// 写入本地技能源
async function writeLocalSkill(repoRoot: string, slug: string): Promise<void> {
  const dir = join(repoRoot, 'src', 'skills', slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), `# ${slug}\n`, 'utf-8');
}

// 写入远程技能缓存（含锁定文件）
async function writeRemoteCache(repoRoot: string, slugs: string[]): Promise<void> {
  const cacheRoot = join(repoRoot, 'build', '.preinstalled-skills-cache');
  await mkdir(cacheRoot, { recursive: true });
  const entries = [];
  for (const slug of slugs) {
    await mkdir(join(cacheRoot, slug), { recursive: true });
    await writeFile(join(cacheRoot, slug, 'SKILL.md'), `# ${slug}\n`, 'utf-8');
    entries.push({ slug, version: 'main', contentHash: `hash-${slug}` });
  }
  await writeFile(
    join(cacheRoot, '.preinstalled-lock.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), skills: entries }),
    'utf-8',
  );
}

// 写入预装清单
async function writeManifest(repoRoot: string): Promise<void> {
  const dir = join(repoRoot, 'resources', 'skills');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'preinstalled-manifest.json'), JSON.stringify({ skills: [] }), 'utf-8');
}

// 写入产物（模拟打包结果）
async function writeOutput(repoRoot: string, slugs: string[]): Promise<void> {
  const outputRoot = join(repoRoot, 'build', 'preinstalled-skills');
  const entries = [];
  for (const slug of slugs) {
    await mkdir(join(outputRoot, slug), { recursive: true });
    await writeFile(join(outputRoot, slug, 'SKILL.md'), `# ${slug}\n`, 'utf-8');
    entries.push({ slug, version: 'local', contentHash: `hash-${slug}` });
  }
  await writeFile(
    join(outputRoot, '.preinstalled-lock.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), skills: entries }),
    'utf-8',
  );
}

// 构造一个「产物与输入一致」的仓库
async function createFreshRepo(slugs: string[]): Promise<PreinstalledSkillsLayout> {
  const repoRoot = await createTempRepo();
  for (const slug of slugs) await writeLocalSkill(repoRoot, slug);
  await writeManifest(repoRoot);
  await writeRemoteCache(repoRoot, []);
  await writeOutput(repoRoot, slugs);
  const layout = resolvePreinstalledSkillsLayout(repoRoot);
  // info 产物需记录输入指纹才判定为新鲜：模拟打包脚本的重建后收尾
  writeFileSync(layout.outputFingerprintPath, `${computeSkillsInputFingerprint(layout)}\n`, 'utf-8');
  return layout;
}

describe('resolvePreinstalledSkillsLayout', () => {
  it('按仓库根派生部署源、清单、缓存与产物路径', () => {
    const layout = resolvePreinstalledSkillsLayout('D:/repo');
    expect(layout.srcSkillsRoot.replace(/\\/g, '/')).toBe('D:/repo/src/skills');
    expect(layout.cacheRoot.replace(/\\/g, '/')).toBe('D:/repo/build/.preinstalled-skills-cache');
    expect(layout.outputRoot.replace(/\\/g, '/')).toBe('D:/repo/build/preinstalled-skills');
    expect(layout.bundleScriptPath.replace(/\\/g, '/')).toBe(
      'D:/repo/scripts/bundle-preinstalled-skills.mjs',
    );
  });
});

describe('evaluatePreinstalledOutput', () => {
  it('产物与输入一致时判定为新鲜', async () => {
    const layout = await createFreshRepo(['computer-info', 'dlna']);
    expect(evaluatePreinstalledOutput(layout)).toEqual({
      fresh: true,
      reasons: [],
      rebuildable: true,
    });
  });

  it('产物目录缺失时判定为陈旧', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.outputRoot, { recursive: true, force: true });
    const state = evaluatePreinstalledOutput(layout);
    expect(state.fresh).toBe(false);
    expect(state.reasons).toContain('产物目录不存在');
  });

  it('本地技能源变更时判定为陈旧（新增技能场景）', async () => {
    const layout = await createFreshRepo(['computer-info']);
    // info 新增一个尚未打包的技能：路径集合变化即指纹变化
    await writeLocalSkill(join(layout.srcSkillsRoot, '..', '..'), 'new-skill');
    const state = evaluatePreinstalledOutput(layout);
    expect(state.fresh).toBe(false);
    expect(state.reasons).toContain('本地技能源或清单已变更');
  });

  it('时间戳超前只触发一次重建，重建后即稳定（不会永久判脏）', async () => {
    const layout = await createFreshRepo(['computer-info']);
    const probe = join(layout.srcSkillsRoot, 'computer-info', 'SKILL.md');
    // info 时间戳推到未来（时钟偏移/git checkout 场景）：指纹变化，需重建一次
    const future = new Date(Date.now() + 3_600_000);
    await utimes(probe, future, future);
    expect(evaluatePreinstalledOutput(layout).fresh).toBe(false);

    // info 重建后写入新指纹，此后不再判脏（这是替换 mtime 大小比较方案的核心收益）
    const result = syncPreinstalledSkillsIfStale(layout, (target) => {
      writeOutputSync(join(target.outputRoot, '..', '..'), ['computer-info']);
    });
    expect(result.rebuilt).toBe(true);
    expect(evaluatePreinstalledOutput(layout).fresh).toBe(true);
    // info 再次同步应直接跳过
    expect(syncPreinstalledSkillsIfStale(layout, () => {
      throw new Error('不应重建');
    }).rebuilt).toBe(false);
  });

  it('产物缺技能目录时判定为陈旧（目录被手工清理）', async () => {
    const layout = await createFreshRepo(['computer-info', 'dlna']);
    await rm(join(layout.outputRoot, 'dlna'), { recursive: true, force: true });
    const state = evaluatePreinstalledOutput(layout);
    expect(state.fresh).toBe(false);
    expect(state.reasons.some((reason) => reason.startsWith('产物缺少技能目录'))).toBe(true);
  });

  it('产物含已移除技能时判定为陈旧（技能从源删除）', async () => {
    const layout = await createFreshRepo(['computer-info', 'obsolete-skill']);
    await rm(join(layout.srcSkillsRoot, 'obsolete-skill'), { recursive: true, force: true });
    const state = evaluatePreinstalledOutput(layout);
    expect(state.fresh).toBe(false);
    expect(state.reasons.some((reason) => reason.startsWith('产物含已移除技能'))).toBe(true);
  });

  it('远程技能缓存缺失时标记为不可重建（防产物被清空且无法复原）', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.cacheRoot, { recursive: true, force: true });
    const state = evaluatePreinstalledOutput(layout);
    expect(state.rebuildable).toBe(false);
  });
});

// 同步写入产物（重建执行器为同步语义，模拟打包脚本的落盘行为）
function writeOutputSync(repoRoot: string, slugs: string[]): void {
  const outputRoot = join(repoRoot, 'build', 'preinstalled-skills');
  const entries = [];
  for (const slug of slugs) {
    mkdirSync(join(outputRoot, slug), { recursive: true });
    writeFileSync(join(outputRoot, slug, 'SKILL.md'), `# ${slug}\n`, 'utf-8');
    entries.push({ slug, version: 'local', contentHash: `hash-${slug}` });
  }
  writeFileSync(
    join(outputRoot, '.preinstalled-lock.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), skills: entries }),
    'utf-8',
  );
}

describe('syncPreinstalledSkillsIfStale', () => {
  it('产物新鲜时不执行重建', async () => {
    const layout = await createFreshRepo(['computer-info']);
    let invoked = 0;
    const result = syncPreinstalledSkillsIfStale(layout, () => {
      invoked += 1;
    });
    expect(invoked).toBe(0);
    expect(result).toEqual({ rebuilt: false, detail: '产物已是最新' });
  });

  it('产物陈旧时调用重建执行器并复检产物', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.outputRoot, { recursive: true, force: true });
    let invoked = 0;
    const result = syncPreinstalledSkillsIfStale(layout, (target) => {
      invoked += 1;
      // info 模拟打包脚本：重建产物目录与锁定文件
      writeOutputSync(join(target.outputRoot, '..', '..'), ['computer-info']);
    });
    expect(invoked).toBe(1);
    expect(result.rebuilt).toBe(true);
    expect(result.detail).toContain('已重建预装技能产物');
  });

  it('缓存缺失时跳过重建并给出补缓存指引', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.cacheRoot, { recursive: true, force: true });
    await rm(layout.outputRoot, { recursive: true, force: true });
    let invoked = 0;
    const result = syncPreinstalledSkillsIfStale(layout, () => {
      invoked += 1;
    });
    expect(invoked).toBe(0);
    expect(result.rebuilt).toBe(false);
    expect(result.detail).toContain('skills:update');
  });

  it('重建抛错时返回失败说明且不向上抛出', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.outputRoot, { recursive: true, force: true });
    const result = syncPreinstalledSkillsIfStale(layout, () => {
      throw new Error('bundle failed');
    });
    expect(result.rebuilt).toBe(false);
    expect(result.detail).toContain('bundle failed');
  });
});

describe('产物完整性', () => {
  it('重建后产物目录、锁定文件与输入指纹均落盘', async () => {
    const layout = await createFreshRepo(['computer-info']);
    await rm(layout.outputRoot, { recursive: true, force: true });
    const result = syncPreinstalledSkillsIfStale(layout, (target) => {
      writeOutputSync(join(target.outputRoot, '..', '..'), ['computer-info']);
    });
    expect(result.rebuilt).toBe(true);
    // info 指纹由同步流程写入，重建后应判定为新鲜
    expect(evaluatePreinstalledOutput(layout).fresh).toBe(true);
    expect(existsSync(join(layout.outputRoot, 'computer-info', 'SKILL.md'))).toBe(true);
    expect(existsSync(layout.outputLockPath)).toBe(true);
    expect(existsSync(layout.outputFingerprintPath)).toBe(true);
  });
});
