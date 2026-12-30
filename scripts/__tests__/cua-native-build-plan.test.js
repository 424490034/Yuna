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
  computeMacBundleDigest,
  coveredMacSwiftFiles,
  createMacNotarizationPlan,
  createWindowsSigntoolArgs,
  macFixtureCompileArgs,
  macFixtureCompilePlan,
  parseDeveloperIdIdentity,
  readMacBundleReceipt,
  resolveMacNotarizationConfig,
  resolveMacSigningIdentity,
  resolveMacSignKeychain,
  resolveWindowsSigningConfig,
  sha256File,
  updateHelperRecordSha256,
} = require('../cua-native-build-plan.cjs');

// 仓库根目录
const repoRoot = join(__dirname, '..', '..');

// 计算内容 sha256
function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

describe('CUA 原生构建计划', () => {
  it('Windows 60 个 C# 文件全部纳入编译入口', () => {
    const files = collectWindowsCsFiles(repoRoot);
    expect(files).toHaveLength(60);
    const uncovered = files.filter((file) => classifyWindowsCsFile(file) === 'uncovered');
    expect(uncovered).toEqual([]);
    expect(files.filter((file) => classifyWindowsCsFile(file) === 'capture-probe')).toEqual([
      'capture-probe/CaptureProbe.cs',
    ]);
  });

  it('macOS 106 个 Swift 文件全部被 SwiftPM 或 fixture 覆盖', () => {
    const all = collectMacSwiftFiles(repoRoot);
    expect(all).toHaveLength(106);
    const coverage = coveredMacSwiftFiles(repoRoot);
    expect(coverage.missing).toEqual([]);
    expect(coverage.covered.size).toBe(106);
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
      env: { CSC_NAME: '-' },
      discoverIdentity: () => 'Developer ID Application: Found (TEAM123456)',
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

  it('未配置 Windows 签名证书时返回 unsigned 并给出告警', () => {
    const config = resolveWindowsSigningConfig({});
    expect(config.configured).toBe(false);
    expect(config.signing).toBe('unsigned');
    expect(config.warning).toContain('CUA_WIN_SIGN_CERT');
    expect(() => createWindowsSigntoolArgs(config, 'helper.exe')).toThrow('未启用');
  });

  it('Windows PFX 与证书指纹两种签名方式生成正确 signtool 参数', () => {
    const pfxConfig = resolveWindowsSigningConfig({
      CUA_WIN_SIGN_CERT: 'D:\\keys\\cua.pfx',
      CUA_WIN_SIGN_PASSWORD: 'secret',
      CUA_WIN_SIGN_TIMESTAMP_URL: 'http://timestamp.example.test',
    });
    expect(pfxConfig).toMatchObject({
      configured: true,
      signing: 'authenticode',
      method: 'pfx',
      certPath: 'D:\\keys\\cua.pfx',
      password: 'secret',
    });
    expect(createWindowsSigntoolArgs(pfxConfig, 'C:\\bin\\helper.exe')).toEqual([
      'sign', '/fd', 'sha256', '/td', 'sha256', '/tr', 'http://timestamp.example.test',
      '/f', 'D:\\keys\\cua.pfx', '/p', 'secret', 'C:\\bin\\helper.exe',
    ]);

    const thumbprintConfig = resolveWindowsSigningConfig({
      CUA_WIN_SIGN_THUMBPRINT: 'ABCDEF0123456789',
      CUA_WIN_SIGNTOOL: 'C:\\sdk\\signtool.exe',
    });
    expect(thumbprintConfig).toMatchObject({
      configured: true,
      signing: 'authenticode',
      method: 'thumbprint',
      thumbprint: 'ABCDEF0123456789',
      signtool: 'C:\\sdk\\signtool.exe',
      timestampUrl: 'http://timestamp.digicert.com',
    });
    expect(createWindowsSigntoolArgs(thumbprintConfig, 'helper.exe')).toEqual([
      'sign', '/fd', 'sha256', '/td', 'sha256', '/tr', 'http://timestamp.digicert.com',
      '/sha1', 'ABCDEF0123456789', 'helper.exe',
    ]);
    expect(() => resolveWindowsSigningConfig({
      CUA_WIN_SIGN_CERT: 'cua.pfx',
      CUA_WIN_SIGN_THUMBPRINT: 'ABCDEF',
    })).toThrow('不能同时配置');
  });

  it('macOS 公证凭据支持钥匙串 profile、Apple ID 与 API Key', () => {
    expect(resolveMacNotarizationConfig({
      APPLE_KEYCHAIN_PROFILE: 'release-profile',
    })).toEqual({
      configured: true,
      method: 'keychain-profile',
      args: ['--keychain-profile', 'release-profile'],
    });
    expect(resolveMacNotarizationConfig({
      APPLE_ID: 'dev@example.test',
      APPLE_ID_PASS: 'app-pass',
      APPLE_TEAM_ID: 'TEAM123456',
    })).toEqual({
      configured: true,
      method: 'apple-id',
      args: ['--apple-id', 'dev@example.test', '--password', 'app-pass', '--team-id', 'TEAM123456'],
    });
    expect(resolveMacNotarizationConfig({
      APPLE_API_KEY: '/keys/AuthKey.p8',
      APPLE_API_KEY_ID: 'KEY123',
      APPLE_API_ISSUER: 'ISSUER123',
    })).toEqual({
      configured: true,
      method: 'api-key',
      args: ['--key', '/keys/AuthKey.p8', '--key-id', 'KEY123', '--issuer', 'ISSUER123'],
    });
  });

  it('macOS 未配置或凭据不完整时返回告警且不启用公证', () => {
    const empty = resolveMacNotarizationConfig({});
    expect(empty.configured).toBe(false);
    expect(empty.warning).toContain('APPLE_KEYCHAIN_PROFILE');

    const partial = resolveMacNotarizationConfig({ APPLE_ID: 'dev@example.test' });
    expect(partial.configured).toBe(false);
    expect(partial.warning).toContain('不完整');

    const partialApi = resolveMacNotarizationConfig({ APPLE_API_KEY: '/keys/AuthKey.p8' });
    expect(partialApi.configured).toBe(false);
    expect(partialApi.warning).toContain('API Key');
    // 不完整的 Apple ID 凭据不得遮蔽完整的 API Key 凭据
    expect(resolveMacNotarizationConfig({
      APPLE_ID: 'dev@example.test',
      APPLE_API_KEY: '/keys/AuthKey.p8',
      APPLE_API_KEY_ID: 'KEY123',
      APPLE_API_ISSUER: 'ISSUER123',
    })).toEqual({
      configured: true,
      method: 'api-key',
      args: ['--key', '/keys/AuthKey.p8', '--key-id', 'KEY123', '--issuer', 'ISSUER123'],
    });
    const bothIncomplete = resolveMacNotarizationConfig({
      APPLE_ID: 'dev@example.test',
      APPLE_API_KEY: '/keys/AuthKey.p8',
    });
    expect(bothIncomplete.configured).toBe(false);
    expect(bothIncomplete.warning).toContain('API Key');
    expect(() => createMacNotarizationPlan({
      appPath: 'app',
      zipPath: 'app.zip',
      credentials: empty,
    })).toThrow('未启用');
  });

  it('macOS 公证计划包含压缩、提交、装订票据与校验命令', () => {
    const credentials = resolveMacNotarizationConfig({ APPLE_KEYCHAIN_PROFILE: 'release-profile' });
    const plan = createMacNotarizationPlan({
      appPath: '/tmp/DSH Computer Use.app',
      zipPath: '/tmp/DSH Computer Use.zip',
      credentials,
    });
    expect(plan.map((step) => [step.command, ...step.args])).toEqual([
      ['/usr/bin/ditto', '-c', '-k', '--keepParent', '/tmp/DSH Computer Use.app', '/tmp/DSH Computer Use.zip'],
      [
        '/usr/bin/xcrun',
        'notarytool',
        'submit',
        '/tmp/DSH Computer Use.zip',
        '--keychain-profile',
        'release-profile',
        '--wait',
      ],
      ['/usr/bin/xcrun', 'stapler', 'staple', '/tmp/DSH Computer Use.app'],
      ['/usr/bin/xcrun', 'stapler', 'validate', '/tmp/DSH Computer Use.app'],
    ]);
  });

  it('macOS 应用包内容摘要随文件内容变化', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-mac-bundle-'));
    try {
      mkdirSync(join(root, 'Contents', 'MacOS'), { recursive: true });
      writeFileSync(join(root, 'Contents', 'Info.plist'), '<plist/>');
      writeFileSync(join(root, 'Contents', 'MacOS', 'dsh-cua-native'), 'binary-v1');
      const first = computeMacBundleDigest(root);
      expect(first).toMatch(/^[a-f0-9]{64}$/u);
      writeFileSync(join(root, 'Contents', 'MacOS', 'dsh-cua-native'), 'binary-v2');
      expect(computeMacBundleDigest(root)).not.toBe(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('签名后更新 helper 构建记录摘要且保留其他字段', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-helper-record-'));
    try {
      const executable = join(root, 'helper.exe');
      const recordPath = join(root, 'helper.json');
      writeFileSync(executable, 'signed-bytes');
      writeFileSync(recordPath, JSON.stringify({
        platform: 'win32-x64',
        sha256: sha256('unsigned'),
        sdk: '0.2.5',
      }));
      const updated = updateHelperRecordSha256(recordPath, executable);
      expect(updated).toEqual({
        platform: 'win32-x64',
        sha256: sha256('signed-bytes'),
        sdk: '0.2.5',
      });
      expect(JSON.parse(require('node:fs').readFileSync(recordPath, 'utf8')).sha256)
        .toBe(sha256('signed-bytes'));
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
