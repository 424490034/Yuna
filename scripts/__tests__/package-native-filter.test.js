const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  matchesPackageConstraint,
  isPackageCompatible,
  collectIncompatiblePackageNames,
  buildNativeLayoutExcludePatterns,
  buildNativeExcludePatterns,
} = require('../package-native-filter.cjs');

/** 在临时 node_modules 中写入包清单 */
function writePackage(root, packageName, manifest) {
  const packageDir = path.join(root, 'node_modules', ...packageName.split('/'));
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(
    path.join(packageDir, 'package.json'),
    JSON.stringify({ name: packageName, ...manifest }),
    'utf8',
  );
}

describe('package-native-filter', () => {
  test('os/cpu/libc 约束按允许项与否定项正确判断', () => {
    expect(matchesPackageConstraint(['win32'], 'win32')).toBe(true);
    expect(matchesPackageConstraint(['win32'], 'darwin')).toBe(false);
    expect(matchesPackageConstraint(['!darwin', 'linux'], 'linux')).toBe(true);
    expect(matchesPackageConstraint(['!darwin'], 'darwin')).toBe(false);
    expect(isPackageCompatible({ os: ['linux'], cpu: ['x64'], libc: ['musl'] }, { platform: 'linux', arch: 'x64', libc: 'glibc' })).toBe(false);
  });

  test('递归扫描不兼容平台包并保留目标平台与未知约束包', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-filter-'));
    try {
      writePackage(root, '@scope/linux-glibc', { os: ['linux'], cpu: ['x64'], libc: ['glibc'] });
      writePackage(root, '@scope/linux-musl', { os: ['linux'], cpu: ['x64'], libc: ['musl'] });
      writePackage(root, '@scope/win-arm64', { os: ['win32'], cpu: ['arm64'] });
      writePackage(root, '@scope/unknown', {});
      const nestedParent = path.join(root, 'node_modules', 'parent');
      fs.mkdirSync(nestedParent, { recursive: true });
      fs.writeFileSync(path.join(nestedParent, 'package.json'), JSON.stringify({ name: 'parent' }), 'utf8');
      writePackage(nestedParent, '@scope/nested-darwin', { os: ['darwin'] });

      const incompatible = collectIncompatiblePackageNames({
        nodeModulesDir: path.join(root, 'node_modules'),
        platform: 'linux',
        arch: 'x64',
        libc: 'glibc',
      });
      expect(incompatible).toEqual(expect.arrayContaining([
        '@scope/linux-musl',
        '@scope/win-arm64',
        '@scope/nested-darwin',
      ]));
      expect(incompatible).not.toContain('@scope/linux-glibc');
      expect(incompatible).not.toContain('@scope/unknown');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('Windows x64 排除其他平台预构建与非目标架构，仅保留 win32-x64 目录', () => {
    const patterns = buildNativeLayoutExcludePatterns({ platform: 'win32', arch: 'x64' });
    expect(patterns).toContain('!**/node_modules/**/prebuilds/darwin-*/**');
    expect(patterns).toContain('!**/node_modules/**/prebuilds/win32-arm64/**');
    expect(patterns).toContain('!**/node_modules/**/bin/napi-v*/linux/**');
    expect(patterns).toContain('!**/node_modules/**/build/koffi/linux_*/**');
    expect(patterns).toContain('!**/node_modules/**/win*-arm64/**');
    expect(patterns).not.toContain('!**/node_modules/**/win*-x64/**');
    expect(patterns).not.toContain('!**/node_modules/**/prebuilds/win32-x64/**');
    expect(patterns).not.toContain('!**/node_modules/**/bin/napi-v*/win32/x64/**');
    expect(patterns).not.toContain('!**/node_modules/**/build/koffi/win32_x64/**');
  });

  test('动态包排除规则包含不兼容包和附加静态包', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-filter-rule-'));
    try {
      writePackage(root, '@deepseek-ai/libreoffice-kit-linux-x64-glibc', {
        os: ['linux'],
        cpu: ['x64'],
      });
      const result = buildNativeExcludePatterns({
        nodeModulesDir: path.join(root, 'node_modules'),
        platform: 'win32',
        arch: 'x64',
        additionalPackageNames: ['sqlite-vec-darwin-x64'],
      });
      expect(result.incompatiblePackageNames).toEqual(expect.arrayContaining([
        '@deepseek-ai/libreoffice-kit-linux-x64-glibc',
        'sqlite-vec-darwin-x64',
      ]));
      expect(result.patterns).toContain('!**/node_modules/@deepseek-ai/libreoffice-kit-linux-x64-glibc/**');
      expect(result.patterns).toContain('!**/node_modules/sqlite-vec-darwin-x64/**');
      expect(result.patterns).toContain('!**/node_modules/**/prebuilds/darwin-*/**');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});