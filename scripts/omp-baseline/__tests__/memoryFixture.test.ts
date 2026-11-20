/**
 * @jest-environment node
 */
/** 记忆夹具测试：写入/清理与既有索引恢复。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeMemoryFixture } from '../memoryFixture';

/** 创建临时工作区。 */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omp-memory-fixture-'));
}

describe('writeMemoryFixture', () => {
  it('写入记忆条目与索引，清理后不残留', () => {
    const root = makeWorkspace();
    const marker = 'OMP-AUX-VALUE-TEST';
    const cleanup = writeMemoryFixture(root, marker);
    const memoryDir = path.join(root, '.yuna', 'memory');
    const entrypoint = path.join(memoryDir, 'MEMORY.md');
    const note = fs
      .readdirSync(memoryDir)
      .find((name) => name.startsWith('omp-aux-'));
    expect(note).toBeTruthy();
    expect(fs.readFileSync(path.join(memoryDir, note as string), 'utf8')).toContain(marker);
    expect(fs.readFileSync(entrypoint, 'utf8')).toContain(note as string);
    cleanup();
    expect(fs.existsSync(memoryDir)).toBe(false);
  });

  it('既有 MEMORY.md 追加索引后在清理时恢复原文', () => {
    const root = makeWorkspace();
    const memoryDir = path.join(root, '.yuna', 'memory');
    const entrypoint = path.join(memoryDir, 'MEMORY.md');
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(entrypoint, '- [既有](existing.md) - 原索引\n', 'utf8');
    const cleanup = writeMemoryFixture(root, 'OMP-AUX-VALUE-KEEP');
    expect(fs.readFileSync(entrypoint, 'utf8')).toContain('OMP 辅助服务基线记忆');
    cleanup();
    expect(fs.readFileSync(entrypoint, 'utf8')).toBe('- [既有](existing.md) - 原索引\n');
  });
});
