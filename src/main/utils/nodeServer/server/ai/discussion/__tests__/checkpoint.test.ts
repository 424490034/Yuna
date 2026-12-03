/**
 * checkpoint 单元测试（task 8：落盘，tmp 目录注入 workspaceRoot 不触真实工作区）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 4 个用例面：
 * - 落盘三文件存在且内容正确
 * - 目录递归创建
 * - discussion.md 含用户/助手分段与附件名
 * - meta.json 字段完整
 * - 根缺省时走默认解析（无根抛错）
 */

import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DesignBrief, DiscussionMessage, DiscussionRail } from '../../../../../../../shared/ide/discussionSettings';
import { removeCheckpoint, writeCheckpoint } from '../checkpoint';

/** 构造 rail */
function makeRail(): DiscussionRail {
  return {
    focus: '导出链路',
    rootQuestion: '导出如何保序？',
    you: '保留进度',
    understanding: '队列缓冲',
    advice: '做原型',
    persisted: false,
  };
}

/** 构造 brief（markdown 原样落盘） */
function makeBrief(): DesignBrief {
  return {
    sessionId: 'disc-ck',
    markdown: '## Design Brief\n\n### 1. 目标与边界\n- 测试',
    rootQuestion: '导出如何保序？',
    changeCount: 2,
    injected: false,
    checkpointPath: '',
  };
}

/** 构造消息历史（含 file 附件消息；file 消息不带 createdAt 覆盖省略分支） */
function makeMessages(): DiscussionMessage[] {
  return [
    { id: 'u1', role: 'user', kind: 'text', text: '讨论导出', createdAt: Date.UTC(2026, 0, 15, 8, 30, 0) },
    { id: 'a1', role: 'assistant', kind: 'text', text: '建议队列', createdAt: Date.UTC(2026, 0, 15, 8, 30, 5) },
    {
      id: 'u2',
      role: 'user',
      kind: 'file',
      text: '设计稿.md',
      attachment: { name: '设计稿.md', content: 'A'.repeat(2500) },
    },
  ];
}

describe('writeCheckpoint', () => {
  /** 每用例独立 tmp 根，用后清理 */
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'yuna-ckpt-test-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('落盘三文件存在且内容正确', async () => {
    const result = await writeCheckpoint({
      sessionId: 'disc-ck',
      brief: makeBrief(),
      messages: makeMessages(),
      rail: makeRail(),
      depth: 2,
      elapsedSec: 125,
      workspaceRoot: root,
    });

    expect(result.dir.replace(/\\/g, '/')).toBe('.yuna/discussions/disc-ck');
    const briefText = await readFile(result.briefPath, 'utf-8');
    expect(briefText).toBe(makeBrief().markdown);
    const meta = JSON.parse(await readFile(result.metaPath, 'utf-8')) as Record<string, unknown>;
    expect(meta.sessionId).toBe('disc-ck');
    expect(meta.depth).toBe(2);
    expect(meta.elapsedSec).toBe(125);
    expect(meta.turnCount).toBe(2);
    expect(meta.changeCount).toBe(2);
    expect(meta.rootQuestion).toBe('导出如何保序？');
    expect(typeof meta.persistedAt).toBe('number');
    expect(result.briefPath).toContain(path.join('.yuna', 'discussions', 'disc-ck'));
  });

  it('目录递归创建（.yuna/discussions/<sessionId> 多级不存在）', async () => {
    // info 嵌套子根模拟多级缺失
    const deepRoot = path.join(root, 'deep', 'nested');
    const result = await writeCheckpoint({
      sessionId: 'disc-deep',
      brief: makeBrief(),
      messages: [],
      rail: makeRail(),
      depth: 1,
      elapsedSec: 0,
      workspaceRoot: deepRoot,
    });
    const meta = await readFile(result.metaPath, 'utf-8');
    expect(JSON.parse(meta).sessionId).toBe('disc-deep');
  });

  it('discussion.md 含用户/助手分段与附件名（附件内容截断 2000 字）', async () => {
    const result = await writeCheckpoint({
      sessionId: 'disc-ck',
      brief: makeBrief(),
      messages: makeMessages(),
      rail: makeRail(),
      depth: 2,
      elapsedSec: 60,
      workspaceRoot: root,
    });
    const transcript = await readFile(result.discussionPath, 'utf-8');
    expect(transcript).toContain('## 用户');
    expect(transcript).toContain('## 助手');
    expect(transcript).toContain('讨论导出');
    expect(transcript).toContain('建议队列');
    expect(transcript).toContain('[附件] 设计稿.md');
    // info 内容截断到前 2000 字
    expect(transcript).toContain('A'.repeat(2000));
    expect(transcript).not.toContain('A'.repeat(2001));
  });

  it('discussion.md 标题行含 createdAt ISO 时间（缺失时省略时间）', async () => {
    const result = await writeCheckpoint({
      sessionId: 'disc-ts',
      brief: makeBrief(),
      messages: makeMessages(),
      rail: makeRail(),
      depth: 2,
      elapsedSec: 60,
      workspaceRoot: root,
    });
    const transcript = await readFile(result.discussionPath, 'utf-8');
    // info 有 createdAt 的消息标题带 ISO 时间
    expect(transcript).toContain('## 用户 2026-01-15T08:30:00.000Z');
    expect(transcript).toContain('## 助手 2026-01-15T08:30:05.000Z');
    // info 无 createdAt 的消息标题不带时间（file 消息分支）
    expect(transcript).toContain('## 用户\n\n[附件] 设计稿.md');
  });

  it('workspaceRoot 缺省走默认解析：无工作区根时抛错', async () => {
    await expect(
      writeCheckpoint({
        sessionId: 'disc-noroot',
        brief: makeBrief(),
        messages: [],
        rail: makeRail(),
        depth: 1,
        elapsedSec: 0,
      }),
    ).rejects.toThrow();
  });

  it('removeCheckpoint 删除会话目录，非法 id 不误删', async () => {
    await writeCheckpoint({
      sessionId: 'disc-ck',
      brief: makeBrief(),
      messages: [],
      rail: makeRail(),
      depth: 1,
      elapsedSec: 0,
      workspaceRoot: root,
    });
    await removeCheckpoint('disc-ck', root);
    await expect(stat(path.join(root, '.yuna', 'discussions', 'disc-ck'))).rejects.toThrow();
    // info 非法 id（路径穿越）静默忽略，不触碰其他目录
    await expect(removeCheckpoint('../evil', root)).resolves.toBeUndefined();
  });
});
