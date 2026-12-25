// 增值模块发版测试：清单解析校验、zip 命名、文件范围规划与完整性校验
import {
  deriveModuleSlug,
  parseRustModuleManifest,
  planRustModuleZipFiles,
  rustModuleManifestBaseName,
  rustModuleZipName,
  verifyRustModuleFiles,
  type RustModuleManifest,
} from '../lib/rust-module-release-core';

/** 构造合法的 super-agent 清单对象 */
function makeSuperAgentManifest(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    kind: 'yuna-super-agent-module',
    schemaVersion: 1,
    moduleId: 'dev.yuna.super-agent',
    moduleVersion: '19.4.1',
    hostProtocol: { min: 1, max: 1 },
    platform: 'win32',
    arch: 'x64',
    entrypoint: 'bin/osa-server.exe',
    files: [
      { path: 'bin/osa-server.exe', sha256: 'a'.repeat(64) },
      { path: 'bin/open-agent-docs.exe', sha256: 'b'.repeat(64) },
    ],
    ...overrides,
  };
}

/** 构造合法的 local-llm 清单对象 */
function makeLocalLlmManifest(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    kind: 'yuna-local-llm-module',
    schemaVersion: 1,
    moduleId: 'dev.yuna.local-llm',
    moduleVersion: '0.1.0',
    hostProtocol: { min: 1, max: 1 },
    platform: 'win32',
    arch: 'x64',
    entrypoint: 'bin/yuna-local-llm.exe',
    files: [{ path: 'bin/yuna-local-llm.exe', sha256: 'c'.repeat(64) }],
    dataLayout: { modelsDir: 'models', logsDir: 'logs' },
    ...overrides,
  };
}

describe('rust-module 清单解析', () => {
  test('解析合法 super-agent 清单并保留契约字段', () => {
    const manifest = parseRustModuleManifest(makeSuperAgentManifest());
    expect(manifest.kind).toBe('yuna-super-agent-module');
    expect(manifest.moduleId).toBe('dev.yuna.super-agent');
    expect(manifest.moduleVersion).toBe('19.4.1');
    expect(manifest.platform).toBe('win32');
    expect(manifest.arch).toBe('x64');
    expect(manifest.entrypoint).toBe('bin/osa-server.exe');
    expect(manifest.files).toHaveLength(2);
  });

  test('解析合法 local-llm 清单', () => {
    const manifest = parseRustModuleManifest(makeLocalLlmManifest());
    expect(manifest.kind).toBe('yuna-local-llm-module');
    expect(manifest.moduleVersion).toBe('0.1.0');
    expect(manifest.files).toHaveLength(1);
  });

  test('拒绝非法 kind、schemaVersion、moduleId、moduleVersion', () => {
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ kind: 'other' }))).toThrow(
      /kind 不受支持/,
    );
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ schemaVersion: 2 }))).toThrow(
      /schemaVersion 必须为 1/,
    );
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ moduleId: 'DEV.A' }))).toThrow(
      /moduleId 非法/,
    );
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ moduleVersion: '1.0' }))).toThrow(
      /moduleVersion 非法/,
    );
  });

  test('拒绝非法 platform、arch、entrypoint 与 files 结构', () => {
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ platform: 'win' }))).toThrow(
      /platform 非法/,
    );
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ arch: 'x86' }))).toThrow(
      /arch 非法/,
    );
    expect(() =>
      parseRustModuleManifest(makeSuperAgentManifest({ entrypoint: 'osa-server.exe' })),
    ).toThrow(/entrypoint 不在 files 中/);
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ entrypoint: 'bin/missing.exe' }))).toThrow(
      /entrypoint 不在 files 中/,
    );
    expect(() => parseRustModuleManifest(makeSuperAgentManifest({ files: [] }))).toThrow(
      /files 不能为空/,
    );
    expect(() =>
      parseRustModuleManifest(
        makeSuperAgentManifest({
          files: [{ path: '../escape.exe', sha256: 'a'.repeat(64) }],
        }),
      ),
    ).toThrow(/文件路径非法/);
    expect(() =>
      parseRustModuleManifest(
        makeSuperAgentManifest({
          files: [
            { path: 'bin/a.exe', sha256: 'a'.repeat(64) },
            { path: 'bin/a.exe', sha256: 'b'.repeat(64) },
          ],
        }),
      ),
    ).toThrow(/文件路径重复/);
    expect(() =>
      parseRustModuleManifest(
        makeSuperAgentManifest({
          files: [{ path: 'bin/a.exe', sha256: 'xyz' }],
        }),
      ),
    ).toThrow(/文件哈希非法/);
    expect(() =>
      parseRustModuleManifest(
        makeSuperAgentManifest({
          files: [{ path: 'bin/a.exe', sha256: 'A'.repeat(64) }],
        }),
      ),
    ).toThrow(/文件哈希非法/);
    expect(() => parseRustModuleManifest('not-an-object')).toThrow(/不是 JSON 对象/);
  });
});

describe('rust-module 命名与范围', () => {
  test('由 kind 推导清单基础文件名', () => {
    expect(rustModuleManifestBaseName('yuna-super-agent-module')).toBe('super-agent-module');
    expect(rustModuleManifestBaseName('yuna-local-llm-module')).toBe('local-llm-module');
  });

  test('由 moduleId 推导 zip slug，兼容非 dev 前缀', () => {
    expect(deriveModuleSlug('dev.yuna.super-agent')).toBe('yuna-super-agent');
    expect(deriveModuleSlug('developer.local-llm')).toBe('developer-local-llm');
    expect(() => deriveModuleSlug('Bad.Id')).toThrow(/模块唯一标识非法/);
  });

  test('zip 名称使用模块版本与平台架构', () => {
    expect(
      rustModuleZipName({
        moduleId: 'dev.yuna.super-agent',
        moduleVersion: '19.4.1',
        platform: 'win32',
        arch: 'x64',
      }),
    ).toBe('yuna-super-agent-module-19.4.1-win32-x64.zip');
    expect(
      rustModuleZipName({
        moduleId: 'dev.yuna.local-llm',
        moduleVersion: '0.1.0',
        platform: 'win32',
        arch: 'x64',
      }),
    ).toBe('yuna-local-llm-module-0.1.0-win32-x64.zip');
  });

  test('zip 范围等于清单加分离签名，与签名文件一致', () => {
    const manifest: RustModuleManifest = parseRustModuleManifest(makeLocalLlmManifest());
    expect(planRustModuleZipFiles(manifest)).toEqual([
      'local-llm-module.json',
      'local-llm-module.sig.json',
      'bin/yuna-local-llm.exe',
    ]);
    const superManifest = parseRustModuleManifest(makeSuperAgentManifest());
    expect(planRustModuleZipFiles(superManifest)).toEqual([
      'super-agent-module.json',
      'super-agent-module.sig.json',
      'bin/osa-server.exe',
      'bin/open-agent-docs.exe',
    ]);
  });
});

describe('rust-module 完整性校验', () => {
  const manifest = parseRustModuleManifest(makeSuperAgentManifest());

  test('全部文件存在且哈希匹配时通过', () => {
    const result = verifyRustModuleFiles({
      manifest,
      moduleDir: 'D:/rust/build/superAgent',
      readFileHash: (absolutePath) => {
        if (absolutePath.endsWith('osa-server.exe')) return 'a'.repeat(64);
        return 'b'.repeat(64);
      },
    });
    expect(result).toEqual([]);
  });

  test('文件缺失与哈希不匹配分别报告', () => {
    const result = verifyRustModuleFiles({
      manifest,
      moduleDir: 'D:/rust/build/superAgent',
      readFileHash: (absolutePath) => {
        if (absolutePath.endsWith('osa-server.exe')) {
          throw new Error('not found');
        }
        return 'wrong';
      },
    });
    expect(result).toEqual([
      '模块文件缺失：bin/osa-server.exe',
      '模块文件哈希不匹配：bin/open-agent-docs.exe',
    ]);
  });
});
