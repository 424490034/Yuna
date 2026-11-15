/**
 * 子代理 worker 入口路径解析：开发态 chunks 子目录与生产 main 目录都要命中。
 */

import path from 'node:path';

import { resolveSubagentWorkerEntryPathFrom } from './subagentWorkerHost';

describe('resolveSubagentWorkerEntryPathFrom', () => {
  it('优先使用同级目录入口', () => {
    const base = path.join('root', 'dist-electron', 'main');
    const direct = path.join(base, 'subagentWorkerEntry.js');
    expect(resolveSubagentWorkerEntryPathFrom(base, (p) => p === direct)).toBe(direct);
  });

  it('同级缺失时回退上级目录（开发态 chunks）', () => {
    const base = path.join('root', 'dist-electron', 'main', 'chunks');
    const parent = path.join('root', 'dist-electron', 'main', 'subagentWorkerEntry.js');
    expect(resolveSubagentWorkerEntryPathFrom(base, (p) => p === parent)).toBe(parent);
  });

  it('两处均缺失时返回同级路径（由调用方报明确错误）', () => {
    const base = path.join('root', 'dist-electron', 'main', 'chunks');
    expect(resolveSubagentWorkerEntryPathFrom(base, () => false)).toBe(
      path.join(base, 'subagentWorkerEntry.js'),
    );
  });
});
