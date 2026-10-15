/**
 * workspaceIndexQueryCore 测试：仅文件、保序、mtime 投影。
 */

import { projectFileEntriesWithMtime, projectFilePaths } from '../workspaceIndexQueryCore';
import type { CollectedEntry } from '../workspaceWalkCore';

const ENTRIES: CollectedEntry[] = [
  { rel: 'b.md', type: 'file' },
  { rel: 'sub', type: 'dir' },
  { rel: 'a.ts', type: 'file', mtimeMs: 42, size: 9 },
];

describe('projectFilePaths', () => {
  it('仅返回文件并保持顺序', () => {
    expect(projectFilePaths(ENTRIES)).toEqual(['b.md', 'a.ts']);
  });
});

describe('projectFileEntriesWithMtime', () => {
  it('返回文件 rel + mtime（缺省 0）', () => {
    expect(projectFileEntriesWithMtime(ENTRIES)).toEqual([
      { rel: 'b.md', mtimeMs: 0 },
      { rel: 'a.ts', mtimeMs: 42 },
    ]);
  });
});
