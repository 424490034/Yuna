// info commandOutputSpill 单测：溢出落盘（阈值判定/未溢出即删/路径可达性）

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createShellOutputSpillWriter,
  SHELL_SPILL_THRESHOLD_BYTES,
} from '../commandOutputSpill';
import { inMemoryArtifactStore } from '../inMemoryArtifactStore';

describe('createShellOutputSpillWriter', () => {
  // info 每个 it 独立临时目录：Windows 下 afterEach rmSync 与下一 it 的 mkdir 同目录
  // 存在句柄释放时序竞态（共享目录曾致写入 ENOENT），隔离后消除
  let workspaceRoot: string;

  beforeEach(() => {
    workspaceRoot = mkdtempSync(path.join(os.tmpdir(), 'cmd-spill-'));
  });

  afterEach(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('无工作区时返回 null（调用方跳过落盘）', () => {
    expect(createShellOutputSpillWriter(undefined)).toBeNull();
  });

  it('无工作区但会话存在时保留到内存产物并广告 artifact:// 位置', () => {
    const sessionId = 'thread-mem-spill';
    inMemoryArtifactStore.clearSession(sessionId);
    try {
      const writer = createShellOutputSpillWriter(undefined, sessionId);
      expect(writer).not.toBeNull();
      writer?.append(Buffer.from('B'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1000), 'utf8'));

      const result = writer!.finalize();

      expect(result.spilled).toBe(true);
      expect(result.logRelPath).toMatch(/^artifact:\/\/\d+$/);
      const id = result.logRelPath.slice('artifact://'.length);
      expect(inMemoryArtifactStore.get(sessionId, id)?.content).toHaveLength(
        SHELL_SPILL_THRESHOLD_BYTES + 1000,
      );
    } finally {
      inMemoryArtifactStore.clearSession(sessionId);
    }
  });

  it('短输出未超阈值：finalize 后删除文件零残留', () => {
    const writer = createShellOutputSpillWriter(workspaceRoot);
    expect(writer).not.toBeNull();
    writer?.append(Buffer.from('short output', 'utf-8'));
    const result = writer!.finalize();
    expect(result.spilled).toBe(false);
    expect(existsSync(path.join(workspaceRoot, result.logRelPath))).toBe(false);
  });

  it('超阈值输出：文件保留在工作区内且内容完整', () => {
    const writer = createShellOutputSpillWriter(workspaceRoot);
    expect(writer).not.toBeNull();
    const big = Buffer.from('A'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 1000), 'utf-8');
    writer?.append(big.slice(0, 600_000));
    writer?.append(big.slice(600_000));
    const result = writer!.finalize();
    expect(result.spilled).toBe(true);
    expect(result.totalBytes).toBe(big.length);
    // info 日志位于工作区相对路径下（模型 read/grep 白名单可达）
    const absolute = path.join(workspaceRoot, result.logRelPath);
    expect(absolute.startsWith(workspaceRoot)).toBe(true);
    expect(readFileSync(absolute, 'utf-8')).toBe(big.toString('utf-8'));
  });

  it('零输出不建文件', () => {
    const writer = createShellOutputSpillWriter(workspaceRoot);
    const result = writer!.finalize();
    expect(result.spilled).toBe(false);
    expect(result.totalBytes).toBe(0);
  });
});
