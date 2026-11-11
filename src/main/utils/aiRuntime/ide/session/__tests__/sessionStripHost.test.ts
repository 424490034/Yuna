/**
 * 会话回放数据剥离宿主单测（干跑 / 落盘 / 最新轮保护 / 畸形行 / 原子替换回退 / 缺省关闭）
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { encodeHeaderLine } from '../sessionJsonlCore';
import { runSessionMaintenance } from '../sessionMaintenanceHost';
import { applySessionStrip } from '../sessionStripHost';
import { planSessionStrip, type SessionStripLine } from '../sessionStripCore';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 固定当前时间（便于空闲判定） */
const NOW = 2_000_000_000_000;

/** 构造结构化助手载荷 */
function envelope(signature: string): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'text', text: '答案' }],
    reasoning: [{ text: '思考', signature, model: 'claude-x', step: 0 }],
  });
}

/** 构造 assistant 消息记录 */
function assistantEntry(input: {
  id: string;
  parentId: string | null;
  signature: string;
}): Record<string, unknown> {
  const content = envelope(input.signature);
  return {
    id: input.id,
    parentId: input.parentId,
    timestamp: 1000,
    kind: 'message',
    role: 'assistant',
    content,
    blocks: [{ type: 'thinking', text: '思考', signature: input.signature }],
    raw: { id: input.id, role: 'assistant', content },
  };
}

/** 构造 tool 结果记录 */
function toolEntry(input: { id: string; parentId: string }): Record<string, unknown> {
  return {
    id: input.id,
    parentId: input.parentId,
    timestamp: 1000,
    kind: 'message',
    role: 'tool',
    content: '工具结果',
  };
}

/** 写会话文件并设置修改时间 */
async function writeSession(input: {
  root: string;
  threadId: string;
  lines: string[];
  mtimeMs: number;
}): Promise<string> {
  const dir = path.join(input.root, 'ws');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${input.threadId}.jsonl`);
  const header = encodeHeaderLine({
    threadId: input.threadId,
    workspaceKey: 'ws',
    title: input.threadId,
    createdAt: 1000,
  });
  await fs.writeFile(file, `${header}${input.lines.join('\n')}\n`, 'utf-8');
  const seconds = input.mtimeMs / 1000;
  await fs.utimes(file, seconds, seconds);
  return file;
}

/** 读取文件行（去掉末尾换行产生的空串） */
async function readLines(file: string): Promise<string[]> {
  const text = await fs.readFile(file, 'utf-8');
  const lines = text.split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/** 判定字符串是否仍含回放态标记 */
function hasReplayState(text: string): boolean {
  return (
    text.includes('"signature"')
    || text.includes('"redactedData"')
    || text.includes('"encrypted_content"')
    || text.includes('"cacheControl"')
  );
}

describe('会话回放数据剥离宿主', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuan-session-strip-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('缺省设置关闭时零行为变化', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    const file = await writeSession({
      root,
      threadId: 't-default',
      lines: [JSON.stringify(first)],
      mtimeMs: NOW - 40 * DAY_MS,
    });
    const before = await fs.readFile(file, 'utf-8');
    const result = await runSessionMaintenance({ root, now: NOW });
    expect(result.strip).toBeUndefined();
    expect(await fs.readFile(file, 'utf-8')).toBe(before);
  });

  it('干跑只统计不改写，30 天内的会话不进入候选', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    const second = assistantEntry({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const oldFile = await writeSession({
      root,
      threadId: 't-old',
      lines: [JSON.stringify(first), JSON.stringify(second)],
      mtimeMs: NOW - 40 * DAY_MS,
    });
    const freshFile = await writeSession({
      root,
      threadId: 't-fresh',
      lines: [JSON.stringify(first), JSON.stringify(second)],
      mtimeMs: NOW - 1 * DAY_MS,
    });
    const oldBefore = await fs.readFile(oldFile, 'utf-8');
    const freshBefore = await fs.readFile(freshFile, 'utf-8');

    const result = await runSessionMaintenance({
      root,
      now: NOW,
      strip: { enabled: true, idleDays: 30, apply: false },
    });

    expect(result.strip).toMatchObject({ dryRun: true, wouldStrip: 1, stripped: 0 });
    expect(result.strip?.records).toBe(1);
    expect(await fs.readFile(oldFile, 'utf-8')).toBe(oldBefore);
    expect(await fs.readFile(freshFile, 'utf-8')).toBe(freshBefore);
  });

  it('落盘剥离旧轮、逐字节保留最新轮并保持修改时间', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    const second = assistantEntry({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const tool = toolEntry({ id: 't1', parentId: 'a2' });
    const file = await writeSession({
      root,
      threadId: 't-apply',
      lines: [JSON.stringify(first), JSON.stringify(second), JSON.stringify(tool)],
      mtimeMs: NOW - 40 * DAY_MS,
    });
    const beforeLines = await readLines(file);
    const beforeMtime = (await fs.stat(file)).mtimeMs;

    const result = await runSessionMaintenance({
      root,
      now: NOW,
      strip: { enabled: true, idleDays: 30, apply: true },
    });

    expect(result.strip).toMatchObject({ dryRun: false, wouldStrip: 1, stripped: 1, records: 1 });
    const afterLines = await readLines(file);
    expect(afterLines).toHaveLength(beforeLines.length);
    expect(hasReplayState(afterLines[1])).toBe(false);
    // 最新轮与其后的工具结果逐字节不变
    expect(afterLines[2]).toBe(beforeLines[2]);
    expect(afterLines[3]).toBe(beforeLines[3]);
    expect(hasReplayState(afterLines[2])).toBe(true);
    // 修改时间保持
    const afterMtime = (await fs.stat(file)).mtimeMs;
    expect(Math.abs(afterMtime - beforeMtime)).toBeLessThan(2);
    // 无临时文件残留
    const dir = path.join(root, 'ws');
    expect((await fs.readdir(dir)).filter((name) => name.includes('.strip-tmp-'))).toEqual([]);

    // 幂等：再次运行无候选
    const rerun = await runSessionMaintenance({
      root,
      now: NOW,
      strip: { enabled: true, idleDays: 30, apply: true },
    });
    expect(rerun.strip).toMatchObject({ wouldStrip: 0, stripped: 0 });
  });

  it('活跃会话跳过剥离', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    await writeSession({
      root,
      threadId: 't-active',
      lines: [JSON.stringify(first)],
      mtimeMs: NOW - 40 * DAY_MS,
    });
    const result = await runSessionMaintenance({
      root,
      now: NOW,
      isActive: () => true,
      strip: { enabled: true, idleDays: 30, apply: true },
    });
    expect(result.strip).toMatchObject({ skippedActive: 1, wouldStrip: 0, stripped: 0 });
  });

  it('畸形行字节保持不变', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    const second = assistantEntry({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const broken = 'not-json{{broken';
    const file = await writeSession({
      root,
      threadId: 't-broken',
      lines: [broken, JSON.stringify(first), JSON.stringify(second)],
      mtimeMs: NOW - 40 * DAY_MS,
    });

    const result = await runSessionMaintenance({
      root,
      now: NOW,
      strip: { enabled: true, idleDays: 30, apply: true },
    });

    expect(result.strip).toMatchObject({ stripped: 1 });
    const afterLines = await readLines(file);
    expect(afterLines[1]).toBe(broken);
    expect(hasReplayState(afterLines[2])).toBe(false);
    expect(hasReplayState(afterLines[3])).toBe(true);
  });

  it('规划后文件变化时原子替换回退，原文件不动', async () => {
    const first = assistantEntry({ id: 'a1', parentId: null, signature: 'sig-old' });
    const second = assistantEntry({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const file = await writeSession({
      root,
      threadId: 't-race',
      lines: [JSON.stringify(first), JSON.stringify(second)],
      mtimeMs: NOW - 40 * DAY_MS,
    });

    const text = await fs.readFile(file, 'utf-8');
    const texts = text.split('\n');
    while (texts.length > 0 && texts[texts.length - 1] === '') {
      texts.pop();
    }
    const lines: SessionStripLine[] = texts.map((line, index) => ({
      index,
      record: JSON.parse(line) as unknown,
      byteLength: Buffer.byteLength(line, 'utf-8'),
    }));
    const plan = planSessionStrip({ lines, branchIds: ['a1', 'a2'] });
    const stat = await fs.stat(file, { bigint: true });
    const snapshot = { size: stat.size, mtimeNs: stat.mtimeNs, atimeNs: stat.atimeNs, ino: stat.ino };

    // 模拟并发写入：末行追加一个空格（行数不变，体积与修改时间变化）
    await fs.appendFile(file, ' ', 'utf-8');

    const applied = await applySessionStrip({
      file,
      snapshot,
      plan,
      lineCount: texts.length,
    });

    expect(applied).toBe(false);
    const afterText = await fs.readFile(file, 'utf-8');
    expect(afterText.endsWith(' ')).toBe(true);
    expect(hasReplayState(afterText)).toBe(true);
    const dir = path.join(root, 'ws');
    expect((await fs.readdir(dir)).filter((name) => name.includes('.strip-tmp-'))).toEqual([]);
  });
});
