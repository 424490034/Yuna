'use strict';

const {
  PINNED_RUST_CHANNEL,
  MIN_RUST_VERSION,
  parseRustcVersion,
  isRustVersionAtLeast,
  mergePathEntries,
} = require('../lib/rustToolchain.cjs');

describe('Rust 工具链固定', () => {
  it('固定通道与最低版本符合上游约束', () => {
    expect(PINNED_RUST_CHANNEL).toBe('nightly-2026-11-08');
    expect(MIN_RUST_VERSION).toBe('1.101');
  });

  it('解析 nightly rustc 版本', () => {
    expect(parseRustcVersion('rustc 1.102.0-nightly (f5cedb83a 2026-11-07)')).toBe('1.102.0');
    expect(parseRustcVersion('invalid')).toBe('');
  });

  it('版本比较覆盖主次补丁位', () => {
    expect(isRustVersionAtLeast('1.102.0', '1.101')).toBe(true);
    expect(isRustVersionAtLeast('1.101.0', '1.101')).toBe(true);
    expect(isRustVersionAtLeast('1.100.1', '1.101')).toBe(false);
    expect(isRustVersionAtLeast('2.0.0', '1.101')).toBe(true);
  });

  it('合并 PATH 时去重且保留顺序', () => {
    expect(
      mergePathEntries(
        ['C:\\cargo\\bin', 'C:\\cmake\\bin', 'C:\\cargo\\bin'],
        'C:\\Windows;C:\\cmake\\bin',
        ';',
      ),
    ).toEqual(['C:\\cargo\\bin', 'C:\\cmake\\bin', 'C:\\Windows']);
  });
});
