const { validateExtraResources } = require('../package-resources.cjs');
const {
  ROOT,
  findError,
  createTempRoot,
  writeTempFile,
} = require('./helpers/packageResourceFixtures');

// 静态资源缺失与构建产物缺失分别校验
describe('资源缺失', () => {
  test('静态源目录缺失时失败', () => {
    const temp = createTempRoot();
    const manifest = [
      {
        id: 'demo.static',
        from: 'resources/missing',
        to: 'missing',
        sourceKind: 'static',
        requiredFiles: ['index.js'],
      },
    ];
    const buildConfig = {
      extraResources: [{ from: 'resources/missing', to: 'missing' }],
    };

    try {
      const result = validateExtraResources({
        buildConfig,
        platformId: 'win32',
        root: temp.root,
        manifest,
      });

      expect(result.ok).toBe(false);
      expect(findError(result, 'missing-source', 'demo.static')).toBeDefined();
    } finally {
      temp.cleanup();
    }
  });

  test('静态目录缺少必需文件时失败', () => {
    const temp = createTempRoot();
    writeTempFile(temp.root, 'resources/demo/index.js', 'module.exports = {};\n');
    const manifest = [
      {
        id: 'demo.static',
        from: 'resources/demo',
        to: 'demo',
        sourceKind: 'static',
        requiredFiles: ['index.js', 'manifest.json'],
      },
    ];
    const buildConfig = {
      extraResources: [{ from: 'resources/demo', to: 'demo' }],
    };

    try {
      const result = validateExtraResources({
        buildConfig,
        platformId: 'win32',
        root: temp.root,
        manifest,
      });

      expect(result.ok).toBe(false);
      expect(findError(result, 'missing-file', 'demo.static')).toBeDefined();
      expect(findError(result, 'missing-file', 'demo.static').path).toContain('manifest.json');
    } finally {
      temp.cleanup();
    }
  });

  test('父目录整体拷贝时按安装落位推导子目录源路径', () => {
    const temp = createTempRoot();
    writeTempFile(temp.root, 'resources/browser-relay/extension/manifest.json', '{}\n');
    const manifest = [
      {
        id: 'browser-relay.extension',
        from: 'resources/browser-relay/extension',
        to: 'browser-relay/extension',
        sourceKind: 'static',
        requiredFiles: ['manifest.json'],
      },
      {
        id: 'browser-relay.native-host',
        from: 'resources/browser-relay/native-host',
        to: 'browser-relay/native-host',
        sourceKind: 'static',
        requiredFiles: ['host.mjs'],
      },
    ];
    const buildConfig = {
      extraResources: [{ from: 'resources/browser-relay', to: 'browser-relay' }],
    };

    try {
      const result = validateExtraResources({
        buildConfig,
        platformId: 'win32',
        root: temp.root,
        manifest,
      });

      expect(result.ok).toBe(false);
      expect(result.checked).toContain('browser-relay.extension');
      expect(findError(result, 'missing-source', 'browser-relay.native-host')).toBeDefined();
    } finally {
      temp.cleanup();
    }
  });

  test('源目录与清单不一致时失败', () => {
    const manifest = [
      {
        id: 'disasm.workers',
        from: 'resources/disasm',
        to: 'disasm',
        sourceKind: 'static',
        requiredFiles: [],
      },
    ];
    const buildConfig = {
      extraResources: [{ from: 'resources/other', to: 'disasm' }],
    };

    const result = validateExtraResources({
      buildConfig,
      platformId: 'win32',
      root: ROOT,
      manifest,
    });

    expect(result.ok).toBe(false);
    expect(findError(result, 'source-mismatch', 'disasm.workers')).toBeDefined();
  });

  test('构建产物在未要求时跳过，在要求时缺失失败', () => {
    const temp = createTempRoot();
    const manifest = [
      {
        id: 'demo.build',
        from: 'dist-electron/daemon',
        to: 'daemon',
        sourceKind: 'build',
        requiredFiles: ['brokerEntry.js'],
      },
    ];
    const buildConfig = {
      extraResources: [{ from: 'dist-electron/daemon', to: 'daemon' }],
    };

    try {
      const skipped = validateExtraResources({
        buildConfig,
        platformId: 'win32',
        root: temp.root,
        manifest,
      });

      expect(skipped.ok).toBe(true);
      expect(skipped.skipped).toContain('demo.build');

      const required = validateExtraResources({
        buildConfig,
        platformId: 'win32',
        root: temp.root,
        manifest,
        requireBuildOutputs: true,
      });

      expect(required.ok).toBe(false);
      expect(findError(required, 'missing-source', 'demo.build')).toBeDefined();
    } finally {
      temp.cleanup();
    }
  });
});
