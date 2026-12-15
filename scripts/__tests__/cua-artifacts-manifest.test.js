const crypto = require('node:crypto');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  REQUIRED_RESOURCE_LAYOUT,
  validateExtraResources,
} = require('../package-resources.cjs');

// 计算内容 sha256
function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// 在临时根目录写入文件
function writeFile(root, relative, content) {
  const target = join(root, relative);
  mkdirSync(require('node:path').dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

// 构造指定平台的最小 CUA 产物夹具
function buildCuaFixture(root, platformKey, platformId, arch, entry) {
  const sourceRoot = `resources/binaries/${platformId}-${arch}`;
  const full = join(root, sourceRoot);
  const records = {
    'shared-texture-hop.node': 'hop-bytes',
    'shared-texture-ingress.node': 'ingress-bytes',
    'frame-forwarding.node': 'frame-bytes',
  };
  for (const [file, content] of Object.entries(records)) {
    writeFile(full, file, content);
    const recordName = file.replace('.node', '.json');
    writeFile(
      full,
      recordName,
      JSON.stringify({ platform: `${platformId}-${arch}`, sha256: sha256(content) }),
    );
  }
  writeFile(full, 'frame-forwarding.LICENSE', 'license');
  writeFile(full, 'dsh-cua-mcp.mjs', '// launcher');
  const suffix = platformKey === 'win' ? '.exe' : '';
  writeFile(full, `cua-animations/dsh-cua-animator${suffix}`, 'animator');
  writeFile(
    full,
    'cua-animations/dsh-cua-animator.json',
    JSON.stringify({ platform: `${platformId}-${arch}`, sha256: sha256('animator') }),
  );
  writeFile(full, `cua-app-cast/dsh-app-cast-helper${suffix}`, 'appcast');
  writeFile(full, 'cua-app-cast/dsh-app-cast-helper.LICENSE', 'license');
  writeFile(
    full,
    'cua-app-cast/dsh-app-cast-helper.json',
    JSON.stringify({ platform: `${platformId}-${arch}`, sha256: sha256('appcast') }),
  );
  if (platformKey === 'win') {
    writeFile(full, 'cua-windows/dsh-cua-windows.exe', 'helper');
    writeFile(full, 'cua-windows/CuaProtocol.dll', 'dll');
    writeFile(
      full,
      'cua-windows/cua-helper.json',
      JSON.stringify({ version: '0.3.0-rc.2', platform: 'windows', sha256: sha256('helper') }),
    );
  } else {
    const bundle = 'b'.repeat(64);
    writeFile(full, 'cua-macos/current.json', JSON.stringify({ bundle }));
    writeFile(
      full,
      `cua-macos/${bundle}/DSH Computer Use.app/Contents/MacOS/dsh-cua-native`,
      'mac-helper',
    );
    writeFile(
      full,
      `cua-macos/${bundle}/DSH Computer Use.app/Contents/Info.plist`,
      '<plist/>',
    );
  }
  writeFile(
    join(root, 'package.json'),
    '',
    '{}',
  );
  return {
    manifest: [entry],
    buildConfig: {
      extraResources: [],
      [platformKey]: {
        extraResources: [{ from: `resources/binaries/${platformId}-\${arch}/`, to: 'binaries/' }],
      },
    },
  };
}

describe('CUA 打包产物清单校验', () => {
  it('清单按平台登记 CUA 产物与校验字段', () => {
    const win = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.win-artifacts');
    const mac = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.mac-artifacts');

    expect(win?.platforms).toEqual(['win']);
    expect(mac?.platforms).toEqual(['mac']);
    expect(win?.requiredFiles).toEqual(
      expect.arrayContaining([
        'cua-windows/dsh-cua-windows.exe',
        'cua-animations/dsh-cua-animator.exe',
        'cua-app-cast/dsh-app-cast-helper.exe',
        'dsh-cua-mcp.mjs',
      ]),
    );
    expect(mac?.requiredFiles).toEqual(
      expect.arrayContaining([
        'cua-macos/current.json',
        'cua-animations/dsh-cua-animator',
        'cua-app-cast/dsh-app-cast-helper',
      ]),
    );
    expect(mac?.bundleReceipt?.field).toBe('bundle');
  });

  it('Windows 产物齐全且摘要一致时校验通过', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'cua-artifacts-win-'));
    try {
      const entry = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.win-artifacts');
      const { manifest, buildConfig } = buildCuaFixture(tempRoot, 'win', 'win32', 'x64', entry);
      const result = validateExtraResources({
        buildConfig,
        manifest,
        platformId: 'win32',
        arch: 'x64',
        root: tempRoot,
        requireBuildOutputs: true,
      });

      expect(result.errors).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.checked).toContain('cua.win-artifacts');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('macOS 产物按 current.json 回执展开应用包文件校验', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'cua-artifacts-mac-'));
    try {
      const entry = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.mac-artifacts');
      const { manifest, buildConfig } = buildCuaFixture(tempRoot, 'mac', 'darwin', 'arm64', entry);
      const result = validateExtraResources({
        buildConfig,
        manifest,
        platformId: 'darwin',
        arch: 'arm64',
        root: tempRoot,
        requireBuildOutputs: true,
      });

      expect(result.errors).toEqual([]);
      expect(result.ok).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('二进制被篡改时报告 checksum-mismatch', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'cua-artifacts-bad-'));
    try {
      const entry = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.win-artifacts');
      const { manifest, buildConfig } = buildCuaFixture(tempRoot, 'win', 'win32', 'x64', entry);
      writeFile(tempRoot, 'resources/binaries/win32-x64/cua-windows/dsh-cua-windows.exe', 'tampered');
      const result = validateExtraResources({
        buildConfig,
        manifest,
        platformId: 'win32',
        arch: 'x64',
        root: tempRoot,
        requireBuildOutputs: true,
      });

      expect(result.ok).toBe(false);
      expect(result.errors.some((error) => error.code === 'checksum-mismatch')).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('构建记录缺少版本戳字段时报告 record-invalid', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'cua-artifacts-record-'));
    try {
      const entry = REQUIRED_RESOURCE_LAYOUT.find((item) => item.id === 'cua.win-artifacts');
      const { manifest, buildConfig } = buildCuaFixture(tempRoot, 'win', 'win32', 'x64', entry);
      writeFile(
        tempRoot,
        'resources/binaries/win32-x64/cua-windows/cua-helper.json',
        JSON.stringify({ platform: 'windows', sha256: sha256('helper') }),
      );
      const result = validateExtraResources({
        buildConfig,
        manifest,
        platformId: 'win32',
        arch: 'x64',
        root: tempRoot,
        requireBuildOutputs: true,
      });

      expect(result.ok).toBe(false);
      expect(result.errors.some((error) => error.code === 'record-invalid')).toBe(true);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
