// 自动更新版本提示核心单元测试
import {
  classifyUpdateVersion,
  compareSemverVersions,
  parseSemverParts,
  shouldPromptForUpdate,
} from '../updateVersionPromptCore';

describe('updateVersionPromptCore', () => {
  describe('parseSemverParts', () => {
    it('解析标准版本、v 前缀、预发布与构建元数据', () => {
      expect(parseSemverParts('1.2.3')).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        prerelease: [],
      });
      expect(parseSemverParts('v2.0.0-beta.1+build.5')?.prerelease).toEqual([
        'beta',
        '1',
      ]);
    });

    it('非法或空版本返回 null', () => {
      expect(parseSemverParts('abc')).toBeNull();
      expect(parseSemverParts('1.2')).toBeNull();
      expect(parseSemverParts('')).toBeNull();
    });
  });

  describe('compareSemverVersions', () => {
    it('语义升级、同版本、降级', () => {
      expect(compareSemverVersions('1.2.3', '1.2.4')).toBe(-1);
      expect(compareSemverVersions('1.2.3', '1.2.3')).toBe(0);
      expect(compareSemverVersions('1.2.4', '1.2.3')).toBe(1);
      expect(compareSemverVersions('v1.2.3', '1.2.3')).toBe(0);
    });

    it('稳定版优先级高于同号预发布', () => {
      expect(compareSemverVersions('1.2.3', '1.2.3-beta.1')).toBe(1);
      expect(compareSemverVersions('1.2.3-beta.1', '1.2.3')).toBe(-1);
    });

    it('预发布标识符按语义比较', () => {
      expect(compareSemverVersions('1.2.3-beta.1', '1.2.3-beta.2')).toBe(-1);
      expect(compareSemverVersions('1.2.3-beta.2', '1.2.3-beta.1')).toBe(1);
      expect(compareSemverVersions('1.2.3-alpha', '1.2.3-beta')).toBe(-1);
      expect(compareSemverVersions('1.2.3-1', '1.2.3-alpha')).toBe(-1);
    });

    it('构建元数据不参与比较', () => {
      expect(compareSemverVersions('1.2.3+build.1', '1.2.3+build.2')).toBe(0);
      expect(compareSemverVersions('1.2.3-beta.1+a', '1.2.3-beta.1+b')).toBe(0);
    });

    it('非法版本返回 null', () => {
      expect(compareSemverVersions('latest', '1.2.3')).toBeNull();
      expect(compareSemverVersions('1.2.3', '1.2.3.4')).toBeNull();
    });
  });

  describe('classifyUpdateVersion', () => {
    it('区分升级、同版本、降级与不可比', () => {
      expect(classifyUpdateVersion('1.0.0', '1.1.0')).toBe('upgrade');
      expect(classifyUpdateVersion('1.0.0', '1.0.0')).toBe('same');
      expect(classifyUpdateVersion('1.1.0', '1.0.0')).toBe('downgrade');
      expect(classifyUpdateVersion('nightly', '1.0.0')).toBe('incomparable');
    });
  });

  describe('shouldPromptForUpdate', () => {
    it('仅远端语义升级时提示', () => {
      expect(shouldPromptForUpdate('1.0.0', '1.0.1')).toBe(true);
      expect(shouldPromptForUpdate('1.0.1', '1.0.1')).toBe(false);
      expect(shouldPromptForUpdate('1.0.1', '1.0.0')).toBe(false);
    });

    it('预发布不产生误提示', () => {
      // 同号预发布不高于稳定版
      expect(shouldPromptForUpdate('1.2.3', '1.2.3-beta.1')).toBe(false);
      // 预发布序号升级应提示
      expect(shouldPromptForUpdate('1.2.3-beta.1', '1.2.3-beta.2')).toBe(true);
      // 预发布序号回退不提示
      expect(shouldPromptForUpdate('1.2.3-beta.2', '1.2.3-beta.1')).toBe(false);
      // 预发布转稳定版应提示
      expect(shouldPromptForUpdate('1.2.3-beta.1', '1.2.3')).toBe(true);
    });

    it('构建元数据差异不提示', () => {
      expect(shouldPromptForUpdate('1.2.3+build.1', '1.2.3+build.2')).toBe(false);
    });

    it('非法版本或缺失远端时安全跳过', () => {
      expect(shouldPromptForUpdate('1.2.3', 'latest')).toBe(false);
      expect(shouldPromptForUpdate('nightly', '2.0.0')).toBe(false);
      expect(shouldPromptForUpdate('1.2.3', null)).toBe(false);
      expect(shouldPromptForUpdate('1.2.3', undefined)).toBe(false);
      expect(shouldPromptForUpdate('1.2.3', '')).toBe(false);
      expect(shouldPromptForUpdate('1.2.3', '   ')).toBe(false);
    });
  });
});
