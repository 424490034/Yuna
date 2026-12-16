// CUA 原生产物准备计划用例：覆盖完整性、摘要、平台校验与源码过期判定。
const crypto = require('node:crypto');
const {
  mkdtempSync,
  mkdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const {
  CUA_ARTIFACTS_STAMP_FILENAME,
  inspectCuaArtifacts,
  latestSourceMtimeMs,
  resolveArtifactPlatformKey,
  writeCuaArtifactStamp,
} = require('../cua-artifacts-prepare.cjs');

// 计算内容 sha256
function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// 在指定根目录写入文件
function writeFile(root, relative, content) {
  const target = join(root, relative);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

// 构造指定平台的 CUA 产物夹具
function buildFixture(root, platformKey, platformId, arch) {
  const platformTag = `${platformId}-${arch}`;
  const records = {
    'shared-texture-hop.node': 'hop-bytes',
    'shared-texture-ingress.node': 'ingress-bytes',
    'frame-forwarding.node': 'frame-bytes',
  };
  for (const [file, content] of Object.entries(records)) {
    writeFile(root, file, content);
    writeFile(root, file.replace('.node', '.json'), JSON.stringify({
      platform: platformTag,
      sha256: sha256(content),
    }));
  }
  writeFile(root, 'frame-forwarding.LICENSE', 'license');
  writeFile(root, 'dsh-cua-mcp.mjs', '// launcher');
  const suffix = platformKey === 'win' ? '.exe' : '';
  const animator = `animator-${platformKey}`;
  writeFile(root, `cua-animations/dsh-cua-animator${suffix}`, animator);
  writeFile(root, 'cua-animations/dsh-cua-animator.json', JSON.stringify({
    platform: platformTag,
    sha256: sha256(animator),
  }));
  const appCast = `appcast-${platformKey}`;
  writeFile(root, `cua-app-cast/dsh-app-cast-helper${suffix}`, appCast);
  writeFile(root, 'cua-app-cast/dsh-app-cast-helper.LICENSE', 'license');
  writeFile(root, 'cua-app-cast/dsh-app-cast-helper.json', JSON.stringify({
    platform: platformTag,
    sha256: sha256(appCast),
  }));
  if (platformKey === 'win') {
    const helper = 'windows-helper';
    writeFile(root, 'cua-windows/dsh-cua-windows.exe', helper);
    writeFile(root, 'cua-windows/CuaProtocol.dll', 'dll');
    writeFile(root, 'cua-windows/cua-helper.json', JSON.stringify({
      version: '0.3.0-rc.2',
      platform: 'windows',
      sha256: sha256(helper),
    }));
  } else {
    const bundle = 'b'.repeat(64);
    writeFile(root, 'cua-macos/current.json', JSON.stringify({ bundle }));
    writeFile(
      root,
      `cua-macos/${bundle}/DSH Computer Use.app/Contents/MacOS/dsh-cua-native`,
      'mac-helper',
    );
    writeFile(
      root,
      `cua-macos/${bundle}/DSH Computer Use.app/Contents/Info.plist`,
      '<plist/>',
    );
  }
  return { platformTag };
}

describe('CUA 原生产物准备检查', () => {
  it('平台映射仅支持 Windows 与 macOS', () => {
    expect(resolveArtifactPlatformKey('win32')).toBe('win');
    expect(resolveArtifactPlatformKey('darwin')).toBe('mac');
    expect(resolveArtifactPlatformKey('linux')).toBeUndefined();
  });

  it('Windows 产物齐全且摘要一致时判定就绪', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-win-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 0,
      });
      expect(result.issues).toEqual([]);
      expect(result.ready).toBe(true);
      expect(result.stamped).toBe(false);

      writeCuaArtifactStamp({ root, platformKey: 'win', arch: 'x64', sourceMtimeMs: 100 });
      const stamped = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 100,
      });
      expect(stamped.ready).toBe(true);
      expect(stamped.stamped).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('macOS 应用包回执展开后校验文件完整性', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-mac-'));
    try {
      buildFixture(root, 'mac', 'darwin', 'arm64');
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'mac',
        arch: 'arm64',
        sourceMtimeMs: 0,
      });
      expect(result.issues).toEqual([]);
      expect(result.ready).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('缺失文件时报告 missing-file', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-missing-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      rmSync(join(root, 'cua-animations', 'dsh-cua-animator.exe'));
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 0,
      });
      expect(result.ready).toBe(false);
      expect(result.issues.some((issue) => issue.code === 'missing-file')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('二进制被篡改时报告 checksum-mismatch', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-checksum-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      writeFile(root, 'cua-windows/dsh-cua-windows.exe', 'tampered');
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 0,
      });
      expect(result.ready).toBe(false);
      expect(result.issues.some((issue) => issue.code === 'checksum-mismatch')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('构建记录平台与当前产物目录不一致时报告 platform-mismatch', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-platform-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      writeFile(
        root,
        'cua-animations/dsh-cua-animator.json',
        JSON.stringify({
          platform: 'win32-arm64',
          sha256: sha256('animator-win'),
        }),
      );
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 0,
      });
      expect(result.ready).toBe(false);
      expect(result.issues.some((issue) => issue.code === 'platform-mismatch')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('源码时间戳更新后报告 source-changed 需要重建', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-stale-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      writeCuaArtifactStamp({ root, platformKey: 'win', arch: 'x64', sourceMtimeMs: 100 });
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: 200,
      });
      expect(result.ready).toBe(false);
      expect(result.issues.some((issue) => issue.code === 'source-changed')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('缺少构建时间戳且产物早于源码时报告 artifact-outdated', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-outdated-'));
    try {
      buildFixture(root, 'win', 'win32', 'x64');
      const past = new Date(Date.now() - 60_000);
      const stampPath = join(root, CUA_ARTIFACTS_STAMP_FILENAME);
      rmSync(stampPath, { force: true });
      utimesSync(join(root, 'dsh-cua-mcp.mjs'), past, past);
      utimesSync(join(root, 'cua-windows', 'dsh-cua-windows.exe'), past, past);
      const result = inspectCuaArtifacts({
        root,
        platformKey: 'win',
        arch: 'x64',
        sourceMtimeMs: Date.now() + 60_000,
      });
      expect(result.ready).toBe(false);
      expect(result.issues.some((issue) => issue.code === 'artifact-outdated')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('源码最新修改时间取目标目录中的最大值', () => {
    const root = mkdtempSync(join(tmpdir(), 'cua-prepare-mtime-'));
    try {
      const first = writeFile(root, 'a.txt', 'a');
      const second = writeFile(root, 'nested/b.txt', 'b');
      const oldTime = new Date(1000);
      const newTime = new Date(5000);
      utimesSync(first, oldTime, oldTime);
      utimesSync(second, newTime, newTime);
      expect(latestSourceMtimeMs([root])).toBeGreaterThanOrEqual(newTime.getTime());
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
