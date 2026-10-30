// 预装技能「差异即更新」部署逻辑的单元测试
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@jest/globals';
import { ensurePreinstalledSkillsInstalled } from '../skill-config';

const tempDirs: string[] = [];

// 创建临时目录，测试结束后统一清理
async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

// 写入技能源目录：<root>/<slug>/SKILL.md
async function writeSkill(
  root: string,
  slug: string,
  content: string,
): Promise<void> {
  await mkdir(join(root, slug), { recursive: true });
  await writeFile(join(root, slug, 'SKILL.md'), content, 'utf-8');
}

// 写入打包产物 lock 文件（contentHash 与源内容对应）
async function writeLock(
  root: string,
  entries: Array<{ slug: string; contentHash: string }>,
): Promise<void> {
  await writeFile(
    join(root, '.preinstalled-lock.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      skills: entries.map((entry) => ({
        slug: entry.slug,
        version: 'local',
        source: 'local',
        contentHash: entry.contentHash,
      })),
    }),
    'utf-8',
  );
}

// 写入预装技能清单文件
async function writeManifest(
  root: string,
  slugs: string[],
): Promise<string> {
  const manifestPath = join(root, 'preinstalled-manifest.json');
  await writeFile(
    manifestPath,
    JSON.stringify({ skills: slugs.map((slug) => ({ slug, local: true })) }),
    'utf-8',
  );
  return manifestPath;
}

// 读取部署后的 marker 文件
async function readMarker(
  targetRoot: string,
  slug: string,
): Promise<{ version: string }> {
  return JSON.parse(
    await readFile(join(targetRoot, slug, '.yuanx-preinstalled.json'), 'utf-8'),
  );
}

describe('ensurePreinstalledSkillsInstalled', () => {
  it('首次安装：目标不存在时部署技能并写入 marker', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const targetRoot = await createTempDir('yuanx-skill-target-');
    await writeSkill(sourceRoot, 'computer-info', 'computer-info V1');
    await writeLock(sourceRoot, [{ slug: 'computer-info', contentHash: 'hash-v1' }]);
    const manifestPath = await writeManifest(sourceRoot, ['computer-info']);

    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });

    // info 技能内容已部署，marker 记录内容哈希版本
    expect(await readFile(join(targetRoot, 'computer-info', 'SKILL.md'), 'utf-8')).toBe(
      'computer-info V1',
    );
    expect((await readMarker(targetRoot, 'computer-info')).version).toBe('hash-v1');
  });

  it('内容变更：lock 哈希变化时替换目标目录并更新 marker', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const targetRoot = await createTempDir('yuanx-skill-target-');

    // info 部署 v1（含将被 v2 删除的旧文件）
    await writeSkill(sourceRoot, 'cron-info', 'cron-info V1');
    await writeFile(join(sourceRoot, 'cron-info', 'old-file.txt'), 'old', 'utf-8');
    await writeLock(sourceRoot, [{ slug: 'cron-info', contentHash: 'hash-v1' }]);
    const manifestPath = await writeManifest(sourceRoot, ['cron-info']);
    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });
    expect(existsSync(join(targetRoot, 'cron-info', 'old-file.txt'))).toBe(true);

    // info 源更新为 v2：内容变化、删除旧文件、新增文件
    await writeSkill(sourceRoot, 'cron-info', 'cron-info V2');
    await rm(join(sourceRoot, 'cron-info', 'old-file.txt'), { force: true });
    await writeFile(join(sourceRoot, 'cron-info', 'new-file.txt'), 'new', 'utf-8');
    await writeLock(sourceRoot, [{ slug: 'cron-info', contentHash: 'hash-v2' }]);

    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });

    // info 目标被整体替换：新内容生效，已删除文件不残留，marker 更新
    expect(await readFile(join(targetRoot, 'cron-info', 'SKILL.md'), 'utf-8')).toBe(
      'cron-info V2',
    );
    expect(existsSync(join(targetRoot, 'cron-info', 'old-file.txt'))).toBe(false);
    expect(existsSync(join(targetRoot, 'cron-info', 'new-file.txt'))).toBe(true);
    expect((await readMarker(targetRoot, 'cron-info')).version).toBe('hash-v2');
  });

  it('内容相同：marker 版本一致时跳过，不动目标目录', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const targetRoot = await createTempDir('yuanx-skill-target-');
    await writeSkill(sourceRoot, 'desktop-wallpaper', 'wallpaper V1');
    await writeLock(sourceRoot, [
      { slug: 'desktop-wallpaper', contentHash: 'hash-v1' },
    ]);
    const manifestPath = await writeManifest(sourceRoot, ['desktop-wallpaper']);
    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });

    // info 用户在目标目录添加额外文件
    await writeFile(join(targetRoot, 'desktop-wallpaper', 'user-file.txt'), 'user', 'utf-8');

    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });

    // info 版本一致跳过：目录未被重建，用户文件保留
    expect(existsSync(join(targetRoot, 'desktop-wallpaper', 'user-file.txt'))).toBe(true);
    expect((await readMarker(targetRoot, 'desktop-wallpaper')).version).toBe('hash-v1');
  });

  it('用户管理保护：目标存在但无 marker 时不覆盖', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const targetRoot = await createTempDir('yuanx-skill-target-');
    await writeSkill(sourceRoot, 'share-folder', 'bundled version');
    await writeLock(sourceRoot, [{ slug: 'share-folder', contentHash: 'hash-v1' }]);
    const manifestPath = await writeManifest(sourceRoot, ['share-folder']);

    // info 目标预先存在用户自装技能（无 marker）
    await writeSkill(targetRoot, 'share-folder', 'user managed version');

    await ensurePreinstalledSkillsInstalled({ manifestPath, sourceRoot, targetRoot });

    // info 无 marker 视为用户管理，不覆盖
    expect(await readFile(join(targetRoot, 'share-folder', 'SKILL.md'), 'utf-8')).toBe(
      'user managed version',
    );
    expect(existsSync(join(targetRoot, 'share-folder', '.yuanx-preinstalled.json'))).toBe(
      false,
    );
  });

  // 写入带 targets 的清单文件（targets 传入时写入，否则省略字段）
  async function writeManifestWithTargets(
    root: string,
    skills: Array<{ slug: string; targets?: string[] }>,
  ): Promise<string> {
    const manifestPath = join(root, 'preinstalled-manifest.json');
    await writeFile(
      manifestPath,
      JSON.stringify({
        skills: skills.map((item) =>
          item.targets ? { slug: item.slug, local: true, targets: item.targets } : { slug: item.slug, local: true },
        ),
      }),
      'utf-8',
    );
    return manifestPath;
  }

  it('双目标部署：targets 含 yuna 时同时部署 openclaw 与 yuna 目录', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const openclawRoot = await createTempDir('yuanx-skill-openclaw-');
    const yunaRoot = await createTempDir('yuanx-skill-yuna-');
    await writeSkill(sourceRoot, 'webapp-testing', 'webapp-testing V1');
    await writeLock(sourceRoot, [{ slug: 'webapp-testing', contentHash: 'hash-v1' }]);
    const manifestPath = await writeManifestWithTargets(sourceRoot, [
      { slug: 'webapp-testing', targets: ['openclaw', 'yuna'] },
    ]);

    await ensurePreinstalledSkillsInstalled({
      manifestPath,
      sourceRoot,
      targetRoot: openclawRoot,
      yunaTargetRoot: yunaRoot,
    });

    // info 两个目标目录均完成部署且写入 marker
    expect(await readFile(join(openclawRoot, 'webapp-testing', 'SKILL.md'), 'utf-8')).toBe(
      'webapp-testing V1',
    );
    expect(await readFile(join(yunaRoot, 'webapp-testing', 'SKILL.md'), 'utf-8')).toBe(
      'webapp-testing V1',
    );
    expect((await readMarker(openclawRoot, 'webapp-testing')).version).toBe('hash-v1');
    expect((await readMarker(yunaRoot, 'webapp-testing')).version).toBe('hash-v1');
  });

  it('缺省目标：targets 未设置时仅部署 openclaw，不进 yuna 目录', async () => {
    const sourceRoot = await createTempDir('yuanx-skill-src-');
    const openclawRoot = await createTempDir('yuanx-skill-openclaw-');
    const yunaRoot = await createTempDir('yuanx-skill-yuna-');
    await writeSkill(sourceRoot, 'cron-info', 'cron-info V1');
    await writeLock(sourceRoot, [{ slug: 'cron-info', contentHash: 'hash-v1' }]);
    const manifestPath = await writeManifestWithTargets(sourceRoot, [
      { slug: 'cron-info' },
    ]);

    await ensurePreinstalledSkillsInstalled({
      manifestPath,
      sourceRoot,
      targetRoot: openclawRoot,
      yunaTargetRoot: yunaRoot,
    });

    // info openclaw 已部署，yuna 目录未被创建
    expect(existsSync(join(openclawRoot, 'cron-info', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(yunaRoot, 'cron-info'))).toBe(false);
  });
});
