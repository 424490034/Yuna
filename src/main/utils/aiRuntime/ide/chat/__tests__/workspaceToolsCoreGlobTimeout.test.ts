/**
 * workspaceToolsCore — glob 枚举墙钟超时纯核心验证：
 * 超时抛 GlobEnumerationTimeoutError、提示明示 INCOMPLETE 且不暗示"不存在"，正常路径不回归。
 */

import {
  GLOB_TIMEOUT_MS,
  GlobEnumerationTimeoutError,
  globTimeoutNotice,
  raceGlobEnumeration,
} from '../workspaceToolsCore';

// info jest 环境的 AbortSignal 缺少静态方法：缺失时补最小实现
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}

describe('raceGlobEnumeration — glob 枚举墙钟超时', () => {
  it('枚举在预算内完成时原样返回结果', async () => {
    const paths = await raceGlobEnumeration(() => Promise.resolve([['a.ts']]), { timeoutMs: 1000 });
    expect(paths).toEqual([['a.ts']]);
  });

  it('枚举超时抛 GlobEnumerationTimeoutError（不吞错、不产出确定性空结果）', async () => {
    await expect(
      raceGlobEnumeration(() => new Promise<string[][]>(() => undefined), { timeoutMs: 20 }),
    ).rejects.toBeInstanceOf(GlobEnumerationTimeoutError);
  }, 5000);

  it('缺省预算为 5 秒（GLOB_TIMEOUT_MS）', () => {
    expect(GLOB_TIMEOUT_MS).toBe(5000);
  });
});

describe('globTimeoutNotice — 超时提示语义', () => {
  it('提示含 INCOMPLETE 与预算时长，不含确定性无命中结论', () => {
    const notice = globTimeoutNotice(5000, 5010);
    expect(notice).toContain('INCOMPLETE');
    expect(notice).toContain('5000');
    expect(notice).not.toContain('No files matched');
    expect(notice).not.toContain('No files found');
  });
});
