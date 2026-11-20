/**
 * 提示前缀稳定验收（P10）
 *
 * 覆盖工具注册顺序无关、同轮重试字节复用、工具段变化隔离与冻结器身份复用。
 */
import { describe, expect, it } from '@jest/globals';

import {
  computeStablePrefix,
  isSameStablePrefix,
  StablePrefixCache,
} from '../contextEntries/stablePrefix';
import {
  createStablePrefixFreezer,
  type StablePrefixIdentityInput,
} from '../contextEntries/stablePrefixFreezer';

/** 工具定义样例（顺序用于验证序列化稳定） */
const READ_TOOL = {
  name: 'read_file',
  description: '读取文件',
  inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
};

/** 第二个工具定义样例 */
const GREP_TOOL = {
  name: 'grep',
  description: '搜索文本',
  inputSchema: { type: 'object', properties: { pattern: { type: 'string' } } },
};

describe('P10 提示前缀稳定', () => {
  it('工具注册顺序变化不改变前缀字节与指纹', () => {
    const system = '你是编程助手。';
    const forward = computeStablePrefix({ system, tools: [READ_TOOL, GREP_TOOL] });
    const reversed = computeStablePrefix({ system, tools: [GREP_TOOL, READ_TOOL] });
    expect(reversed.bytes).toBe(forward.bytes);
    expect(reversed.fingerprint).toBe(forward.fingerprint);
    expect(isSameStablePrefix(forward, reversed)).toBe(true);
  });

  it('同轮重试复用冻结前缀，工具变化只改工具段', () => {
    const system = '稳定系统提示';
    const cache = new StablePrefixCache();
    expect(cache.build({ system, tools: [READ_TOOL] })).toBe(true);
    const first = cache.read();
    expect(first).not.toBeNull();
    expect(cache.build({ system, tools: [READ_TOOL] })).toBe(false);
    expect(cache.read()?.bytes).toBe(first?.bytes);

    expect(cache.build({ system, tools: [READ_TOOL, GREP_TOOL] })).toBe(true);
    const changed = cache.read();
    expect(changed?.bytes.startsWith(`${system}\n`)).toBe(true);
    expect(changed?.fingerprint).not.toBe(first?.fingerprint);
  });

  it('冻结器身份一致时直接复用产物', () => {
    const freezer = createStablePrefixFreezer();
    const input = { system: 's', tools: [READ_TOOL] };
    const build = jest.fn((value: StablePrefixIdentityInput) =>
      computeStablePrefix({ system: value.system, tools: [...value.tools] }),
    );
    const first = freezer.get('scope', input, build);
    const second = freezer.get('scope', input, build);
    expect(first.reason).toBe('first-build');
    expect(second.reason).toBe('identity-hit');
    expect(second.reused).toBe(true);
    expect(second.prefix).toBe(first.prefix);
    expect(build).toHaveBeenCalledTimes(1);
  });
});
