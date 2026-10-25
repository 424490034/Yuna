/** 稳定前缀冻结：同指纹复用、变化替换 */
import { createStablePrefixFreezer, type StablePrefix } from '../stablePrefix';

/** 构造快照 */
function prefix(fingerprint: string): StablePrefix {
  return { bytes: fingerprint, byteLength: fingerprint.length, toolsRevision: 'r1', fingerprint };
}

describe('稳定前缀冻结', () => {
  it('同指纹返回同一对象', () => {
    const freezer = createStablePrefixFreezer();
    const first = freezer.get('t|m', () => prefix('a'));
    const second = freezer.get('t|m', () => prefix('a'));
    expect(second).toBe(first);
  });

  it('指纹变化替换缓存', () => {
    const freezer = createStablePrefixFreezer();
    freezer.get('t|m', () => prefix('a'));
    const next = freezer.get('t|m', () => prefix('b'));
    expect(next.fingerprint).toBe('b');
  });
});
