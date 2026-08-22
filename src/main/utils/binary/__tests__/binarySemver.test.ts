// src/main/utils/binary/__tests__/binarySemver.test.ts
import { normalizeVersion, isValidSemver, isSameVersion } from '../binarySemver';

describe('binarySemver', () => {
  it('normalizeVersion 去除 v 前缀与首尾空格', () => {
    expect(normalizeVersion('v1.2.3')).toBe('1.2.3');
    expect(normalizeVersion('  1.2.3  ')).toBe('1.2.3');
  });

  it('normalizeVersion 非法输入返回空串', () => {
    expect(normalizeVersion('')).toBe('');
    expect(normalizeVersion('abc')).toBe('abc');
  });

  it('isValidSemver 接受标准 semver 与 v 前缀', () => {
    expect(isValidSemver('1.2.3')).toBe(true);
    expect(isValidSemver('v1.2.3')).toBe(true);
  });

  it('isValidSemver 接受预发布与构建元数据', () => {
    expect(isValidSemver('1.2.3-beta.1')).toBe(true);
    expect(isValidSemver('1.2.3+build.5')).toBe(true);
  });

  it('isValidSemver 拒绝非法串', () => {
    expect(isValidSemver('1.2')).toBe(false);
    expect(isValidSemver('latest')).toBe(false);
    expect(isValidSemver('1.2.3.4')).toBe(false);
    expect(isValidSemver('')).toBe(false);
  });

  it('isSameVersion 归一化后精确相等', () => {
    expect(isSameVersion('v1.2.3', '1.2.3')).toBe(true);
    expect(isSameVersion('1.2.3', '1.2.4')).toBe(false);
  });
});
