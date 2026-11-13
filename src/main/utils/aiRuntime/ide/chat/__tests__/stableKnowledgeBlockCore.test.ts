/**
 * stableKnowledgeBlockCore 单测：稳定字节渲染、volatile 剥离、会话级冻结、刷新失败静默、巩固桥接
 */

import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { appendMemoryNotes, writeMemoryTopicFile } from '../../memory/memdir';
import { dispatchConsolidationCompleted } from '../../memory/memoryConsolidationAdapter';
import { ensureStableKnowledgeSeeds } from '../stableKnowledgeSeedCore';
import {
  acquireSessionStableKnowledgeBlock,
  installStableKnowledgeConsolidationBridge,
  peekStableKnowledgePendingNextSession,
  refreshStableKnowledgeBlockAfterConsolidation,
  renderStableKnowledgeBlock,
  resetStableKnowledgeBlockStore,
  STABLE_KNOWLEDGE_BLOCK_BUDGET_CHARS,
} from '../stableKnowledgeBlockCore';
import type { StableKnowledgeSeed } from '../stableKnowledgeSeedCore';

/** 建临时工作区根 */
async function makeRoot(): Promise<string> {
  const root = path.join(process.cwd(), '.tmp-stable-knowledge-block-test', randomUUID());
  await fs.mkdir(root, { recursive: true });
  return root;
}

/** 写入项目元数据 + 一条记忆并完成首次播种 */
async function seedProject(root: string, buildCommand: string): Promise<void> {
  await fs.writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'demo-app', version: '1.2.3', description: '演示项目' }),
    'utf-8',
  );
  await appendMemoryNotes(root, [
    { title: '构建命令', description: '项目构建约定', type: 'project', content: `构建命令: ${buildCommand}` },
  ]);
  await ensureStableKnowledgeSeeds(root, { enabled: true });
}

/** 构造带 volatile 元数据的种子集合 */
function seedsWithVolatile(seededAt: string, updatedAt: string): StableKnowledgeSeed[] {
  return [
    { id: 'a-overview', name: '项目概览', content: '概览正文', source: 'project', seededAt, updatedAt },
    { id: 'b-convention', name: '构建约定', content: '约定正文', source: 'memory', seededAt, updatedAt },
  ];
}

describe('renderStableKnowledgeBlock 渲染', () => {
  it('带包裹标签渲染且字节稳定，volatile 字段不入块', () => {
    const first = renderStableKnowledgeBlock(seedsWithVolatile('2026-01-01', '2026-01-02'));
    const second = renderStableKnowledgeBlock(seedsWithVolatile('2099-09-09', '2099-12-31'));
    expect(first).toBe(second);
    expect(first.startsWith('<stable_knowledge>\n')).toBe(true);
    expect(first.endsWith('\n</stable_knowledge>')).toBe(true);
    expect(first).toContain('# 项目概览');
    expect(first).toContain('# 构建约定');
    expect(first).not.toContain('2026');
    expect(first).not.toContain('2099');
  });

  it('空种子集渲染为空串', () => {
    expect(renderStableKnowledgeBlock([])).toBe('');
  });

  it('低于最小预算拒绝渲染，正常预算截断保留完整包裹', () => {
    const longSeed: StableKnowledgeSeed[] = [
      { id: 'big', name: '大块', content: '字'.repeat(8000), source: 'memory' },
    ];
    expect(renderStableKnowledgeBlock(longSeed, 10)).toBe('');
    const tight = renderStableKnowledgeBlock(longSeed, 600);
    expect(tight.startsWith('<stable_knowledge>\n')).toBe(true);
    expect(tight.endsWith('\n</stable_knowledge>')).toBe(true);
    expect(tight).toContain('截断');
  });

  it('每条种子超出份额时仍保留全部种子（预扣段头与分节分隔开销）', () => {
    const seeds: StableKnowledgeSeed[] = [
      { id: 'a', name: '项目规范', content: 'x'.repeat(40_000), source: 'memory' },
      { id: 'b', name: '项目决策', content: 'y'.repeat(40_000), source: 'memory' },
      { id: 'c', name: '用户偏好', content: 'z'.repeat(40_000), source: 'memory' },
    ];
    const block = renderStableKnowledgeBlock(seeds, 16_000);
    expect(block.length).toBeLessThanOrEqual(16_000);
    expect(block).toContain('# 项目规范');
    expect(block).toContain('# 项目决策');
    expect(block).toContain('# 用户偏好');
    expect(block).toContain('截断');
  });

  it('缺省预算常量为渲染上限', () => {
    const longSeed: StableKnowledgeSeed[] = [
      { id: 'big', name: '大块', content: '字'.repeat(STABLE_KNOWLEDGE_BLOCK_BUDGET_CHARS), source: 'memory' },
    ];
    const block = renderStableKnowledgeBlock(longSeed);
    expect(block.length).toBeLessThanOrEqual(STABLE_KNOWLEDGE_BLOCK_BUDGET_CHARS);
  });
});

describe('acquireSessionStableKnowledgeBlock 会话级冻结', () => {
  let root: string;

  beforeEach(async () => {
    resetStableKnowledgeBlockStore();
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(path.join(process.cwd(), '.tmp-stable-knowledge-block-test'), { recursive: true, force: true });
    resetStableKnowledgeBlockStore();
  });

  it('会话中触发刷新不改变当前会话已注入块；重开后新块生效', async () => {
    await seedProject(root, 'v1');
    const blockA = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    expect(blockA).toContain('v1');
    await writeMemoryTopicFile(root, '构建命令.md', {
      title: '构建命令',
      description: '项目构建约定',
      type: 'project',
      content: '构建命令: v2',
    });
    await refreshStableKnowledgeBlockAfterConsolidation({ root, enabled: true });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(true);
    const blockA2 = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    expect(blockA2).toBe(blockA);
    expect(blockA2).not.toContain('v2');
    const blockB = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-b', enabled: true });
    expect(blockB).toContain('v2');
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
    const blockB2 = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-b', enabled: true });
    expect(blockB2).toBe(blockB);
  });

  it('关闭态不取块不落盘，行为与未接入前一致', async () => {
    await seedProject(root, 'v1');
    const block = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a' });
    expect(block).toBeUndefined();
    await refreshStableKnowledgeBlockAfterConsolidation({ root });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
  });

  it('刷新失败静默：不抛出、不置 pending、已冻结块不受影响', async () => {
    await seedProject(root, 'v1');
    const blockA = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    expect(blockA).toContain('v1');
    // info 将注册表目录路径占位为文件，使刷新落盘必然失败
    await fs.rm(path.join(root, '.yuna', 'memory', '.stable-knowledge'), { recursive: true, force: true });
    await fs.writeFile(path.join(root, '.yuna', 'memory', '.stable-knowledge'), 'blocker', 'utf-8');
    await expect(
      refreshStableKnowledgeBlockAfterConsolidation({ root, enabled: true }),
    ).resolves.toBeUndefined();
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
    const blockA2 = await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    expect(blockA2).toBe(blockA);
  });
});

describe('installStableKnowledgeConsolidationBridge 巩固完成桥接', () => {
  let root: string;

  beforeEach(async () => {
    resetStableKnowledgeBlockStore();
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(path.join(process.cwd(), '.tmp-stable-knowledge-block-test'), { recursive: true, force: true });
    resetStableKnowledgeBlockStore();
  });

  it('巩固完成事件触发刷新并标记 pending-next-session；卸载后不再触发', async () => {
    await seedProject(root, 'v1');
    await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    const uninstall = installStableKnowledgeConsolidationBridge({ root, enabled: true });
    await dispatchConsolidationCompleted({ kept: 1, merged: 0, dropped: 0 });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(true);
    // info 消费 pending 后卸载桥接，再次派发不应再产生 pending
    await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-b', enabled: true });
    uninstall();
    await dispatchConsolidationCompleted({ kept: 1, merged: 0, dropped: 0 });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
  });

  it('重复安装幂等：仅一个监听器生效', async () => {
    await seedProject(root, 'v1');
    const uninstall1 = installStableKnowledgeConsolidationBridge({ root, enabled: true });
    const uninstall2 = installStableKnowledgeConsolidationBridge({ root, enabled: true });
    expect(uninstall2).toBe(uninstall1);
    await dispatchConsolidationCompleted({ kept: 0, merged: 0, dropped: 0 });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(true);
    await acquireSessionStableKnowledgeBlock({ root, sessionKey: 's-a', enabled: true });
    uninstall2();
    await dispatchConsolidationCompleted({ kept: 0, merged: 0, dropped: 0 });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
  });

  it('关闭态安装为无操作桥接', async () => {
    await seedProject(root, 'v1');
    const uninstall = installStableKnowledgeConsolidationBridge({ root });
    await dispatchConsolidationCompleted({ kept: 1, merged: 0, dropped: 0 });
    expect(peekStableKnowledgePendingNextSession(root)).toBe(false);
    uninstall();
  });
});
