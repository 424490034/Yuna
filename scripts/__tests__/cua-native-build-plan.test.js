// CUA 原生构建计划用例：校验 Windows/macOS 原生源码全量覆盖、signing 身份解析与 helper 元数据字段。
const crypto = require('node:crypto');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  buildMacHelperManifest,
  buildWindowsHelperManifest,
  classifyWindowsCsFile,
  collectDirectoryFiles,
  collectMacSwiftFiles,
  collectWindowsCsFiles,
  coveredMacSwiftFiles,
  macFixtureCompileArgs,
  macFixtureCompilePlan,
  parseDeveloperIdIdentity,
  readMacBundleReceipt,
  resolveMacSigningIdentity,
  resolveMacSignKeychain,
  sha256File,
} = require('../cua-native-build-plan.cjs');

// 仓库根目录
const repoRoot = join(__dirname, '..', '..');

// 计算内容 sha256
function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

describe('CUA 原生构建计划', () => {
  it('Windows 56 个 C# 文件全部纳入编译入口', () => {
    const files = collectWindowsCsFiles(repoRoot);
    expect(files).toHaveLength(56);
    const uncovered = files.filter((file) => classifyWindowsCsFile(file) === 'uncovered');
    expect(uncovered).toEqual([]);
    expect(files.filter((file) => classifyWindowsCsFile(file) === 'capture-probe')).toEqual([
      'capture-probe/CaptureProbe.cs',
    ]);
  });

  it('macOS 105 个 Swift 文件全部被 SwiftPM 或 fixture 覆盖', () => {
    const all = collectMacSwiftFiles(repoRoot);
    expect(all).toHaveLength(105);
    const coverage = coveredMacSwiftFiles(repoRoot);
    expect(coverage.missing).toEqual([]);
    expect(coverage.covered.size).toBe(105);
  });

  it('fixture 清单覆盖全部独立 fixture 源文件', () => {
    const plan = macFixtureCompilePlan();
    const sources = plan.flatMap((fixture) => fixture.sources).filter((source) => source.startsWith('tests/'));
    const fixtures = collectMacSwiftFiles(repoRoot).filter((file) => /^tests\/[^/]+\.swift$/u.test(file));
    expect([...sources].sort()).toEqual(fixtures.sort());
  });

  it('全量链接型 fixture 排除 Main.swift 并保留解析库参数', () => {
    const nativeRoot = join(repoRoot, 'native', 'cua-macos', 'native');
    const fixture = macFixtureCompilePlan().find((entry) => entry.name === 'ChildProjectionFixture');
    const args = macFixtureCompileArgs(fixture, nativeRoot, join(nativeRoot, 'out'));
    expect(args).toContain('-parse-as-library');
    expect(args).toContain('-swift-version');
    expect(args.some((arg) => arg.endsWith('ChildProjectionFixture.swift'))).toBe(true);
    expect(args.some((arg) => arg.endsWith('Protocol.swift'))).toBe(true);
    expect(args.some((arg) => arg.endsWith('Main.swift'))).toBe(false);
  });

  it('单文件 fixture 不附加解析库与语言版本参数', () => {
    const nativeRoot = join(repoRoot, 'native', 'cua-macos', 'native');
    const fixture = macFixtureCompilePlan().find((entry) => entry.name === 'PasteFixture');
    const args = macFixtureCompileArgs(fixture, nativeRoot, join(nativeRoot, 'out'));
    expect(args).not.toContain('-parse-as-library');
    expect(args).not.toContain('-swift-version');
    expect(args[0]).toBe(join(nativeRoot, 'tests', 'PasteFixture.swift'));
  });

  it('签名身份按显式环境变量优先级解析', () => {
    const env = {
      CSC_NAME: 'Developer ID Application: Host App (TEAM123456)',
      APPLE_SIGNING_IDENTITY: 'Developer ID Application: Other (TEAM123456)',
      CUA_MAC_SIGN_IDENTITY: 'Developer ID Application: Cua (TEAM123456)',
    };
    expect(resolveMacSigningIdentity({ env, discoverIdentity: () => undefined })).toEqual({
      identity: 'Developer ID Application: Host App (TEAM123456)',
      source: 'env:CSC_NAME',
      degraded: false,
    });
    expect(resolveMacSigningIdentity({
      env: { APPLE_SIGNING_IDENTITY: 'Developer ID Application: App (TEAM123456)' },
      discoverIdentity: () => undefined,
    }).source).toBe('env:APPLE_SIGNING_IDENTITY');
    expect(resolveMacSigningIdentity({
      env: { CUA_MAC_SIGN_IDENTITY: 'Developer ID Application: Cua (TEAM123456)' },
      discoverIdentity: () => undefined,
    }).source).toBe('env:CUA_MAC_SIGN_IDENTITY');
  });

  it('无显式身份时走钥匙串发现，发现失败或关闭自动发现时降级 ad-hoc', () => {
    expect(resolveMacSigningIdentity({
      env: {},
      discoverIdentity: () => 'Developer ID Application: Found (TEAM123456)',
    })).toEqual({
      identity: 'Developer ID Application: Found (TEAM123456)',
      source: 'keychain',
      degraded: false,
    });
    expect(resolveMacSigningIdentity({
      env: {},
      discoverIdentity: () => {
        throw new Error('security failed');
      },
    })).toEqual({ identity: '-', source: 'adhoc', degraded: true });
    expect(resolveMacSigningIdentity({
      env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
      discoverIdentity: () => 'Developer ID Application: Found (TEAM123456)',
    })).toEqual({ identity: '-', source: 'adhoc', degraded: true });
  });

  it('钥匙串参数仅接受绝对路径', () => {
    expect(resolveMacSignKeychain({ CUA_MAC_SIGN_KEYCHAIN: 'relative.p12' })).toBeUndefined();
    expect(resolveMacSignKeychain({ CUA_MAC_SIGN_KEYCHAIN: '/Users/build/login.keychain-db' }))
      .toBe('/Users/build/login.keychain-db');
    expect(resolveMacSignKeychain({ CSC_KEYCHAIN: 'D:\\keys\\build.p12' })).toBe('D:\\keys\\build.p12');
  });

  it('从 security 输出解析首个 Developer ID Application 身份', () => {
    const output = [
      '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Apple Development: Dev (TEAM123456)"',
      '  2) ABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCD "Developer ID Application: Yuna (TEAM123456)"',
    ].join('\n');
    expect(parseDeveloperIdIdentity(output)).toBe('Developer ID Application: Yuna (TEAM123456)');
    expect(parseDeveloperIdIdentity('')).toBeUndefined();
  });

  it('Windows helper 元数据字段顺序与摘要可验证', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-windows-manifest-'));
    try {
      mkdirSync(join(root, 'runtimes'), { recursive: true });
      writeFileSync(join(root, 'dsh-cua-windows.exe'), 'exe-bytes');
      writeFileSync(join(root, 'CuaProtocol.dll'), 'dll-bytes');
      writeFileSync(join(root, 'runtimes', 'config.json'), 'runtime');
      writeFileSync(join(root, 'cua-helper.json'), '{}');
      const manifest = buildWindowsHelperManifest({
        directory: root,
        version: '0.3.0',
        commit: 'a'.repeat(40),
        buildKey: 'b'.repeat(64),
        architecture: 'x64',
      });
      expect(Object.keys(manifest)).toEqual([
        'schemaVersion',
        'platform',
        'buildKey',
        'version',
        'commit',
        'architecture',
        'executable',
        'sha256',
        'signing',
        'files',
      ]);
      expect(manifest.platform).toBe('windows');
      expect(manifest.executable).toBe('dsh-cua-windows.exe');
      expect(manifest.sha256).toBe(sha256('exe-bytes'));
      expect(manifest.files['dsh-cua-windows.exe']).toBe(sha256('exe-bytes'));
      expect(manifest.files['CuaProtocol.dll']).toBe(sha256('dll-bytes'));
      expect(manifest.files['runtimes/config.json']).toBe(sha256('runtime'));
      expect(manifest.files['cua-helper.json']).toBeUndefined();
      expect(sha256File(join(root, 'CuaProtocol.dll'))).toBe(sha256('dll-bytes'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('macOS helper 元数据读取 current.json 回执', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-mac-manifest-'));
    try {
      const bundle = 'c'.repeat(64);
      writeFileSync(join(root, 'current.json'), JSON.stringify({ bundle }));
      expect(readMacBundleReceipt(root)).toBe(bundle);
      expect(buildMacHelperManifest({
        directory: root,
        version: '0.3.0',
        commit: 'a'.repeat(40),
        buildKey: 'b'.repeat(64),
        architecture: 'arm64',
        identity: '-',
      })).toMatchObject({
        platform: 'darwin',
        signing: 'adhoc',
        architecture: 'arm64',
        bundle,
      });
      writeFileSync(join(root, 'current.json'), JSON.stringify({ bundle: 'bad' }));
      expect(() => readMacBundleReceipt(root)).toThrow('无效的 macOS 回执');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('目录文件清单排除指定文件名并返回 posix 相对路径', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-dir-files-'));
    try {
      mkdirSync(join(root, 'a', 'b'), { recursive: true });
      writeFileSync(join(root, 'a', 'b', 'x.txt'), 'x');
      writeFileSync(join(root, 'skip.json'), '{}');
      writeFileSync(join(root, 'root.txt'), 'r');
      expect(collectDirectoryFiles(root, ['skip.json'])).toEqual(['a/b/x.txt', 'root.txt']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
