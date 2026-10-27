/**
 * 会话清单扫描符号链接处理单测
 * 覆盖：别名桶 realpath 去重、桶 symlink 越界拒绝、文件 symlink 发现与去重
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { encodeHeaderLine } from '../sessionJsonlCore';
import { scanSessionStore } from '../sessionMaintenanceHost';

/** 写入一个最小会话文件（头部 + 单条消息） */
async function writeSession(dir: string, workspace: string, threadId: string): Promise<void> {
  const target = path.join(dir, workspace);
  await fs.mkdir(target, { recursive: true });
  const header = encodeHeaderLine({
    threadId,
    workspaceKey: workspace,
    title: threadId,
    createdAt: 1000,
  });
  await fs.writeFile(path.join(target, `${threadId}.jsonl`), `${header}\n`, 'utf-8');
}

/** 探测当前环境是否具备目录链接创建能力（Windows junction 恒可用；其余平台 dir symlink） */
async function canCreateDirLink(dir: string): Promise<boolean> {
  try {
    const probe = path.join(dir, 'link-probe-dir');
    if (process.platform === 'win32') {
      await fs.symlink(dir, probe, 'junction');
    } else {
      await fs.symlink(dir, probe, 'dir');
    }
    await fs.rm(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** 探测当前环境是否具备文件 symlink 创建权限（Windows 无开发者模式时 EPERM） */
async function canCreateFileSymlink(dir: string): Promise<boolean> {
  try {
    const target = path.join(dir, 'symlink-probe-target.txt');
    await fs.writeFile(target, 'x', 'utf-8');
    const probe = path.join(dir, 'symlink-probe-file');
    await fs.symlink(target, probe, 'file');
    await fs.unlink(probe);
    return true;
  } catch {
    return false;
  }
}

/** 创建指向目标目录的目录链接（Windows 用 junction，其余平台用 dir symlink） */
async function createDirLink(target: string, linkPath: string): Promise<void> {
  if (process.platform === 'win32') {
    await fs.symlink(target, linkPath, 'junction');
  } else {
    await fs.symlink(target, linkPath, 'dir');
  }
}

/** 汇总扫描结果的线程 id（排序后比较，顺序无关） */
function sortedThreadIds(files: Awaited<ReturnType<typeof scanSessionStore>>): string[] {
  return files.map((item) => item.threadId).sort();
}

describe('会话扫描符号链接处理', () => {
  let root = '';
  let canDirLink = false;
  let canFileSymlink = false;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-sym-'));
    canDirLink = await canCreateDirLink(root);
    canFileSymlink = await canCreateFileSymlink(root);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('别名桶与真实桶指向同一目录时只列出一份会话', async () => {
    if (!canDirLink) {
      return;
    }
    await writeSession(root, 'ws-real', 't1');
    await writeSession(root, 'ws-real', 't2');
    await createDirLink(path.join(root, 'ws-real'), path.join(root, 'ws-alias'));
    const scanned = await scanSessionStore(root);
    expect(sortedThreadIds(scanned)).toEqual(['t1', 't2']);
    // 同一线程不因桶别名重复出现
    const ids = scanned.map((item) => item.threadId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('仅经符号链接桶可达的会话仍被发现', async () => {
    if (!canDirLink) {
      return;
    }
    // 深层目录不是桶级条目，唯一入口是根下的符号链接桶
    await writeSession(path.join(root, 'nested'), 'deep', 't9');
    await createDirLink(path.join(root, 'nested', 'deep'), path.join(root, 'alias'));
    const scanned = await scanSessionStore(root);
    expect(sortedThreadIds(scanned)).toEqual(['t9']);
  });

  it('符号链接桶指向根外时不越界列举', async () => {
    if (!canDirLink) {
      return;
    }
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-out-'));
    try {
      await writeSession(outside, '.', 'escape');
      await writeSession(root, 'ws', 'inside');
      await createDirLink(outside, path.join(root, 'alias-out'));
      const scanned = await scanSessionStore(root);
      expect(sortedThreadIds(scanned)).toEqual(['inside']);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('会话文件符号链接正常发现且与物理文件去重', async () => {
    if (!canFileSymlink) {
      // Windows 无开发者模式权限时跳过（junction 无法链接文件）
      return;
    }
    await writeSession(root, 'ws-a', 't1');
    const realFile = path.join(root, 'ws-a', 't1.jsonl');
    const linkDir = path.join(root, 'ws-b');
    await fs.mkdir(linkDir, { recursive: true });
    await fs.symlink(realFile, path.join(linkDir, 't1.jsonl'), 'file');
    const scanned = await scanSessionStore(root);
    expect(sortedThreadIds(scanned)).toEqual(['t1']);
    expect(scanned).toHaveLength(1);
  });

  it('根外符号链接转录文件按转录发现', async () => {
    if (!canFileSymlink) {
      return;
    }
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-out-'));
    try {
      // 暂存转录（根外单文件，经转录级符号链接引入）
      await writeSession(outside, '.', 'staged');
      await writeSession(root, 'ws', 'inside');
      await fs.symlink(
        path.join(outside, 'staged.jsonl'),
        path.join(root, 'ws', 'staged.jsonl'),
        'file',
      );
      const scanned = await scanSessionStore(root);
      expect(sortedThreadIds(scanned)).toEqual(['inside', 'staged']);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});
