/**
 * stableKnowledgeSeedCore 单测：幂等播种、空项目不播种、create-only 语义、启用判定、刷新更新
 */

import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { appendMemoryNotes, writeMemoryTopicFile } from '../../memory/memdir';
import {
  deriveStableKnowledgeSeedCandidates,
  ensureStableKnowledgeSeeds,
  loadStableKnowledgeSeeds,
  refreshStableKnowledgeSeeds,
  stableKnowledgeRegistryPath,
  STABLE_KNOWLEDGE_ENABLED_DEFAULT,
} from '../stableKnowledgeSeedCore';

/** 建临时工作区根 */
async function makeRoot(): Promise<string> {
  const root = path.join(process.cwd(), '.tmp-stable-knowledge-seed-test', randomUUID());
  await fs.mkdir(root, { recursive: true });
  return root;
}

/** 写入 package.json 项目元数据 */
async function writePackageJson(root: string, name: string, version: string, description: string): Promise<void> {
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name, version, description }),
    'utf-8',
  );
}

/** 读取注册表原始字节（文本） */
async function readRawRegistry(root: string): Promise<string> {
  return fs.readFile(stableKnowledgeRegistryPath(root), 'utf-8');
}

describe('ensureStableKnowledgeSeeds 首启幂等播种', () => {
  let root: string;

  beforeEach(async () => {
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(path.join(process.cwd(), '.tmp-stable-knowledge-seed-test'), { recursive: true, force: true });
  });

  it('首启播种：项目元数据 + 记忆巩固产物均入种子集', async () => {
    await writePackageJson(root, 'demo-app', '1.2.3', '演示项目');
    await appendMemoryNotes(root, [
      { title: '构建命令', description: '项目构建约定', type: 'project', content: '构建命令: pnpm run build' },
    ]);
    const result = await ensureStableKnowledgeSeeds(root, { enabled: true });
    expect(result.added).toBe(2);
    expect(result.total).toBe(2);
    expect(result.wrote).toBe(true);
    const seeds = await loadStableKnowledgeSeeds(root);
    const ids = seeds.map((seed) => seed.id).sort();
    expect(ids).toEqual(['memory-构建命令', 'project-overview']);
    const project = seeds.find((seed) => seed.id === 'project-overview');
    expect(project?.content).toContain('demo-app');
    expect(project?.content).toContain('1.2.3');
    const memory = seeds.find((seed) => seed.id === 'memory-构建命令');
    expect(memory?.content).toContain('pnpm run build');
    expect(memory?.source).toBe('memory');
  });

  it('二次播种零改写：不再写入注册表文件', async () => {
    await writePackageJson(root, 'demo-app', '1.2.3', '演示项目');
    await ensureStableKnowledgeSeeds(root, { enabled: true });
    const rawBefore = await readRawRegistry(root);
    const second = await ensureStableKnowledgeSeeds(root, { enabled: true });
    expect(second.added).toBe(0);
    expect(second.wrote).toBe(false);
    const rawAfter = await readRawRegistry(root);
    expect(rawAfter).toBe(rawBefore);
  });

  it('create-only：数据源变更后再次播种不改既有条目', async () => {
    await appendMemoryNotes(root, [
      { title: '构建命令', description: '项目构建约定', type: 'project', content: '构建命令: v1' },
    ]);
    await ensureStableKnowledgeSeeds(root, { enabled: true });
    await writeMemoryTopicFile(root, '构建命令.md', {
      title: '构建命令',
      description: '项目构建约定',
      type: 'project',
      content: '构建命令: v2',
    });
    const second = await ensureStableKnowledgeSeeds(root);
    expect(second.wrote).toBe(false);
    const seeds = await loadStableKnowledgeSeeds(root);
    expect(seeds.find((seed) => seed.id === 'memory-构建命令')?.content).toContain('v1');
  });

  it('空项目不播种：无元数据无记忆产物时不落任何文件', async () => {
    const result = await ensureStableKnowledgeSeeds(root);
    expect(result.added).toBe(0);
    expect(result.wrote).toBe(false);
    await expect(fs.stat(stableKnowledgeRegistryPath(root))).rejects.toBeTruthy();
    await expect(fs.stat(path.join(root, '.yuna'))).rejects.toBeTruthy();
  });

  it('启用判定缺省关闭：不传 enabled 时不播种，显式开启才生效', async () => {
    await writePackageJson(root, 'demo-app', '1.2.3', '演示项目');
    expect(STABLE_KNOWLEDGE_ENABLED_DEFAULT).toBe(false);
    const closed = await ensureStableKnowledgeSeeds(root);
    expect(closed.wrote).toBe(false);
    await expect(fs.stat(stableKnowledgeRegistryPath(root))).rejects.toBeTruthy();
    const opened = await ensureStableKnowledgeSeeds(root, { enabled: true });
    expect(opened.wrote).toBe(true);
  });
});

describe('refreshStableKnowledgeSeeds 后台刷新', () => {
  let root: string;

  beforeEach(async () => {
    root = await makeRoot();
    await writePackageJson(root, 'demo-app', '1.2.3', '演示项目');
    await appendMemoryNotes(root, [
      { title: '构建命令', description: '项目构建约定', type: 'project', content: '构建命令: v1' },
    ]);
    await ensureStableKnowledgeSeeds(root, { enabled: true });
  });

  afterEach(async () => {
    await fs.rm(path.join(process.cwd(), '.tmp-stable-knowledge-seed-test'), { recursive: true, force: true });
  });

  it('刷新既有条目内容并新增新主题种子', async () => {
    await writeMemoryTopicFile(root, '构建命令.md', {
      title: '构建命令',
      description: '项目构建约定',
      type: 'project',
      content: '构建命令: v2',
    });
    await appendMemoryNotes(root, [
      { title: '发布流程', description: '发布约定', type: 'project', content: '发布前跑 lint 与 jest' },
    ]);
    const result = await refreshStableKnowledgeSeeds(root, { enabled: true });
    expect(result.updated).toBeGreaterThanOrEqual(1);
    expect(result.added).toBe(1);
    expect(result.wrote).toBe(true);
    const seeds = await loadStableKnowledgeSeeds(root);
    expect(seeds.find((seed) => seed.id === 'memory-构建命令')?.content).toContain('v2');
    expect(seeds.find((seed) => seed.id === 'memory-发布流程')?.content).toContain('lint');
  });

  it('数据无变化时不写入注册表', async () => {
    const rawBefore = await readRawRegistry(root);
    const result = await refreshStableKnowledgeSeeds(root, { enabled: true });
    expect(result.wrote).toBe(false);
    expect(await readRawRegistry(root)).toBe(rawBefore);
  });

  it('关闭态刷新为空操作', async () => {
    await writeMemoryTopicFile(root, '构建命令.md', {
      title: '构建命令',
      description: '项目构建约定',
      type: 'project',
      content: '构建命令: v2',
    });
    const result = await refreshStableKnowledgeSeeds(root, { enabled: false });
    expect(result.wrote).toBe(false);
    const seeds = await loadStableKnowledgeSeeds(root);
    expect(seeds.find((seed) => seed.id === 'memory-构建命令')?.content).toContain('v1');
  });
});

describe('deriveStableKnowledgeSeedCandidates 派生细节', () => {
  let root: string;

  beforeEach(async () => {
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(path.join(process.cwd(), '.tmp-stable-knowledge-seed-test'), { recursive: true, force: true });
  });

  it('记忆种子正文剥离 frontmatter 并按上限截断', async () => {
    const longContent = Array.from({ length: 200 }, (_, i) => `第${i}行稳定知识`).join('\n');
    await appendMemoryNotes(root, [
      { title: '长记忆', description: '超长正文', type: 'project', content: longContent },
    ]);
    const candidates = await deriveStableKnowledgeSeedCandidates(root);
    const memory = candidates.find((seed) => seed.id === 'memory-长记忆');
    expect(memory).toBeDefined();
    expect(memory?.content).not.toContain('name:');
    expect(memory?.content.length).toBeLessThanOrEqual(1200);
    expect(memory?.content.startsWith('第0行稳定知识')).toBe(true);
  });

  it('package.json 损坏时静默跳过项目种子', async () => {
    await fs.writeFile(path.join(root, 'package.json'), '{broken json', 'utf-8');
    const candidates = await deriveStableKnowledgeSeedCandidates(root);
    expect(candidates.find((seed) => seed.id === 'project-overview')).toBeUndefined();
  });
});
