/**
 * workspaceIndexQueryCore 测试：仅文件、保序、mtime 投影与 index 指标采样。
 */

import { projectFileEntriesWithMtime, projectFilePaths } from '../workspaceIndexQueryCore';
import type { CollectedEntry } from '../workspaceWalkCore';
import { getPerfWatchdog, resetPerfWatchdog } from '../../../perf/perfWatchdogRuntime';

const ENTRIES: CollectedEntry[] = [
  { rel: 'b.md', type: 'file' },
  { rel: 'sub', type: 'dir' },
  { rel: 'a.ts', type: 'file', mtimeMs: 42, size: 9 },
];

describe('projectFilePaths', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  it('仅返回文件并保持顺序', () => {
    expect(projectFilePaths(ENTRIES)).toEqual(['b.md', 'a.ts']);
  });

  it('投影成功后写入 index 样本', () => {
    projectFilePaths(ENTRIES);
    expect(getPerfWatchdog().getSampleCount('index')).toBe(1);
  });

  it('投影成功后写入根规模维度样本', () => {
    projectFilePaths(ENTRIES);
    expect(getPerfWatchdog().getDimensionSampleCount('index|rootScale=small')).toBe(1);
  });
});

describe('projectFileEntriesWithMtime', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  it('返回文件 rel + mtime（缺省 0）', () => {
    expect(projectFileEntriesWithMtime(ENTRIES)).toEqual([
      { rel: 'b.md', mtimeMs: 0 },
      { rel: 'a.ts', mtimeMs: 42 },
    ]);
  });

  it('投影成功后写入 index 样本', () => {
    projectFileEntriesWithMtime(ENTRIES);
    expect(getPerfWatchdog().getSampleCount('index')).toBe(1);
  });

  it('投影成功后写入根规模维度样本', () => {
    projectFileEntriesWithMtime(ENTRIES);
    expect(getPerfWatchdog().getDimensionSampleCount('index|rootScale=small')).toBe(1);
  });
});
