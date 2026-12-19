/**
 * 本地 LLM 模块解析器测试：路径约束、符号链接、签名、宿主兼容性与文件哈希。
 *
 * @jest-environment node
 */

import { sign } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  LOCAL_LLM_FAULT_CODES,
  type LocalLlmHostProfile,
  type LocalLlmModuleManifest,
  type LocalLlmModuleSelection,
  type LocalLlmResult,
  type ResolvedLocalLlmModule,
} from '../../../../shared/localLlm/contracts';
import { resolveLocalLlmModule } from '../LocalLlmModuleResolver';
import type { LocalLlmTrustedPublicKeys } from '../moduleSignature';
import {
  createTestModuleKey,
  createTestModule,
  getTestHostProfile,
  sha256Hex,
  TEST_ENTRYPOINT,
  tryCreateSymlink,
  type CreateTestModuleInput,
  type CreatedTestModule,
  type TestModuleKey,
} from './helpers/moduleFixture';

// 测试专用可信密钥
const trustedKey = createTestModuleKey('trusted-key');

// 注入解析器的可信公钥表
const trustedPublicKeys: LocalLlmTrustedPublicKeys = {
  [trustedKey.keyId]: trustedKey.publicKeyPem,
};

// 每个用例创建的临时目录，用完后统一清理
const tempRoots: string[] = [];

// 创建一个独立临时目录
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-resolver-'));
  tempRoots.push(root);
  return root;
}

// 在临时目录下创建默认有效模块
async function createValidModule(
  overrides: Partial<CreateTestModuleInput> = {},
): Promise<CreatedTestModule> {
  const root = path.join(await makeTempRoot(), 'module');
  return createTestModule({ root, key: trustedKey, ...overrides });
}

// 用指定密钥对当前清单字节重新签名
async function resignModule(
  module: CreatedTestModule,
  key: TestModuleKey,
): Promise<void> {
  const manifestBytes = await readFile(module.manifestPath);
  await writeFile(
    module.signaturePath,
    JSON.stringify({
      algorithm: 'ed25519',
      keyId: key.keyId,
      signature: sign(null, manifestBytes, key.privateKey).toString('base64'),
    }),
    'utf8',
  );
}

// 解析文件夹选择并返回结果
async function resolveFolder(
  folderPath: string,
  extra: {
    trustedPublicKeys?: LocalLlmTrustedPublicKeys;
    host?: LocalLlmHostProfile;
  } = {},
): Promise<LocalLlmResult<ResolvedLocalLlmModule>> {
  return resolveLocalLlmModule({
    selection: { kind: 'folder', path: folderPath },
    trustedPublicKeys: extra.trustedPublicKeys ?? trustedPublicKeys,
    host: extra.host,
  });
}

afterEach(async () => {
  for (const root of tempRoots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('LocalLlmModuleResolver', () => {
  it('解析文件夹入口并返回真实路径、清单摘要与可信 keyId', async () => {
    const module = await createValidModule();
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.selection).toEqual({
        kind: 'folder',
        path: module.root,
      });
      expect(result.value.moduleRoot).toBe(await realpath(module.root));
      expect(result.value.manifestPath).toBe(
        await realpath(module.manifestPath),
      );
      expect(result.value.entrypointPath).toBe(
        await realpath(module.entrypointPath),
      );
      expect(result.value.manifest.moduleId).toBe('test.local-llm');
      expect(result.value.manifest.moduleVersion).toBe('1.0.0');
      expect(result.value.manifestSha256).toBe(sha256Hex(module.manifestBytes));
      expect(result.value.keyId).toBe(trustedKey.keyId);
    }
  });

  it('支持 SPKI DER base64 公钥注入', async () => {
    const module = await createValidModule();
    const result = await resolveFolder(module.root, {
      trustedPublicKeys: { [trustedKey.keyId]: trustedKey.publicKeyBase64 },
    });
    expect(result.ok).toBe(true);
  });

  it.each([
    {
      name: '可执行文件入口',
      createSelection: (
        module: CreatedTestModule,
      ): LocalLlmModuleSelection => ({
        kind: 'file',
        path: module.entrypointPath,
      }),
    },
    {
      name: '以 file 种类选择的清单 JSON',
      createSelection: (
        module: CreatedTestModule,
      ): LocalLlmModuleSelection => ({
        kind: 'file',
        path: module.manifestPath,
      }),
    },
    {
      name: '以 manifest 种类选择的清单 JSON',
      createSelection: (
        module: CreatedTestModule,
      ): LocalLlmModuleSelection => ({
        kind: 'manifest',
        path: module.manifestPath,
      }),
    },
  ])('统一解析 $name 为模块目录与入口', async ({ createSelection }) => {
    const module = await createValidModule();
    const result = await resolveLocalLlmModule({
      selection: createSelection(module),
      trustedPublicKeys,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.moduleRoot).toBe(await realpath(module.root));
      expect(result.value.entrypointPath).toBe(
        await realpath(module.entrypointPath),
      );
      expect(result.value.selection).toEqual(createSelection(module));
    }
  });

  it('file 种类选择同目录非入口文件时拒绝', async () => {
    const extraBytes = Buffer.from('runtime-dll-content', 'utf8');
    const module = await createValidModule({
      extraFiles: { 'lib/runtime.dll': extraBytes },
      manifestOverrides: {
        files: [
          {
            path: TEST_ENTRYPOINT,
            sha256: sha256Hex(Buffer.from('test-local-llm-engine-binary')),
          },
          { path: 'lib/runtime.dll', sha256: sha256Hex(extraBytes) },
        ],
      },
    });
    const result = await resolveLocalLlmModule({
      selection: {
        kind: 'file',
        path: path.join(module.root, 'lib', 'runtime.dll'),
      },
      trustedPublicKeys,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid,
      );
    }
  });

  it('文件夹缺少清单或选择路径不存在时返回 module_not_found', async () => {
    const emptyRoot = await makeTempRoot();
    const missingFolder = path.join(emptyRoot, 'not-exists');
    const cases: Array<{ selection: LocalLlmModuleSelection }> = [
      { selection: { kind: 'folder', path: emptyRoot } },
      { selection: { kind: 'folder', path: missingFolder } },
      {
        selection: { kind: 'file', path: path.join(emptyRoot, 'missing.exe') },
      },
    ];
    for (const item of cases) {
      const result = await resolveLocalLlmModule({
        selection: item.selection,
        trustedPublicKeys,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe(LOCAL_LLM_FAULT_CODES.moduleNotFound);
      }
    }
  });

  it.each([
    {
      name: '平台不匹配',
      manifest: (host: LocalLlmHostProfile) => ({
        host,
        hostOverride: undefined,
      }),
      host: (host: LocalLlmHostProfile): LocalLlmHostProfile => ({
        ...host,
        platform: host.platform === 'win32' ? 'linux' : 'win32',
      }),
      expected: LOCAL_LLM_FAULT_CODES.platformUnsupported,
    },
    {
      name: '架构不匹配',
      manifest: (host: LocalLlmHostProfile) => ({
        host,
        hostOverride: undefined,
      }),
      host: (host: LocalLlmHostProfile): LocalLlmHostProfile => ({
        ...host,
        arch: host.arch === 'x64' ? 'arm64' : 'x64',
      }),
      expected: LOCAL_LLM_FAULT_CODES.archUnsupported,
    },
    {
      name: '协议不兼容',
      manifest: (host: LocalLlmHostProfile) => ({
        host,
        hostOverride: undefined,
      }),
      host: (host: LocalLlmHostProfile): LocalLlmHostProfile => ({
        ...host,
        protocolVersion: host.protocolVersion + 10,
      }),
      expected: LOCAL_LLM_FAULT_CODES.protocolIncompatible,
    },
  ])('宿主$name时返回对应稳定故障码', async ({ host, expected }) => {
    const module = await createValidModule();
    const result = await resolveFolder(module.root, {
      host: host(getTestHostProfile()),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(expected);
    }
  });

  it.each([
    { name: '父目录穿越', unsafePath: '../evil.exe' },
    { name: '中间目录穿越', unsafePath: 'bin/../../evil.exe' },
    { name: '绝对路径', unsafePath: '/tmp/evil.exe' },
    { name: '反斜杠', unsafePath: 'bin\\evil.exe' },
    { name: '盘符', unsafePath: 'C:/evil.exe' },
    { name: 'NUL 字符', unsafePath: 'bin/ev\u0000il.exe' },
  ])('清单路径包含$name时直接拒绝', async ({ unsafePath }) => {
    const module = await createValidModule({
      mutateManifest: (manifest) => ({
        ...manifest,
        entrypoint: unsafePath,
        files: [{ path: unsafePath, sha256: manifest.files[0].sha256 }],
      }),
    });
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestPathUnsafe,
      );
    }
  });

  it.each([
    {
      name: '入口不属于 files',
      mutate: (manifest: LocalLlmModuleManifest) => ({
        ...manifest,
        entrypoint: 'bin/other.exe',
      }),
      expected: LOCAL_LLM_FAULT_CODES.moduleManifestEntrypointMissing,
    },
    {
      name: 'files 路径重复',
      mutate: (manifest: LocalLlmModuleManifest) => ({
        ...manifest,
        files: [...manifest.files, ...manifest.files],
      }),
      expected: LOCAL_LLM_FAULT_CODES.moduleManifestDuplicateFile,
    },
    {
      name: '清单出现未知字段',
      mutate: (manifest: LocalLlmModuleManifest) => ({
        ...manifest,
        unexpected: true,
      }),
      expected: LOCAL_LLM_FAULT_CODES.moduleManifestUnknownField,
    },
    {
      name: '文件哈希格式非法',
      mutate: (manifest: LocalLlmModuleManifest) => ({
        ...manifest,
        files: [{ path: manifest.entrypoint, sha256: 'NOT_A_SHA256' }],
      }),
      expected: LOCAL_LLM_FAULT_CODES.moduleManifestHashInvalid,
    },
  ])('清单$name时返回结构校验故障', async ({ mutate, expected }) => {
    const module = await createValidModule({ mutateManifest: mutate });
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(expected);
    }
  });

  it('清单不是合法 JSON 时返回 module_manifest_invalid', async () => {
    const module = await createValidModule();
    await writeFile(module.manifestPath, '{ not valid json', 'utf8');
    await resignModule(module, trustedKey);
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestInvalid,
      );
    }
  });

  it('缺少签名、签名篡改与签名者不可信分别返回对应故障码', async () => {
    const missingSignature = await createValidModule({ writeSignature: false });
    const missingResult = await resolveFolder(missingSignature.root);
    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok) {
      expect(missingResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureMissing,
      );
    }

    const tampered = await createValidModule();
    await writeFile(
      tampered.signaturePath,
      JSON.stringify({
        algorithm: 'ed25519',
        keyId: trustedKey.keyId,
        signature: Buffer.alloc(64, 7).toString('base64'),
      }),
      'utf8',
    );
    const tamperedResult = await resolveFolder(tampered.root);
    expect(tamperedResult.ok).toBe(false);
    if (!tamperedResult.ok) {
      expect(tamperedResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      );
    }

    const unknownKeyModule = await createValidModule();
    const unknownKey = createTestModuleKey('unknown-key');
    const unknownBytes = await readFile(unknownKeyModule.manifestPath);
    await writeFile(
      unknownKeyModule.signaturePath,
      JSON.stringify({
        algorithm: 'ed25519',
        keyId: 'unknown-key',
        signature: sign(null, unknownBytes, unknownKey.privateKey).toString(
          'base64',
        ),
      }),
      'utf8',
    );
    const unknownResult = await resolveFolder(unknownKeyModule.root);
    expect(unknownResult.ok).toBe(false);
    if (!unknownResult.ok) {
      expect(unknownResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestKeyUntrusted,
      );
    }
  });

  it('清单任意一个原始字节变化都会让既有签名失效', async () => {
    const module = await createValidModule();
    const original = await readFile(module.manifestPath);
    await writeFile(
      module.manifestPath,
      Buffer.concat([original, Buffer.from('\n')]),
    );
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      );
    }
  });

  it('清单列出的文件缺失时返回 module_file_missing', async () => {
    const missingEntry = await createValidModule();
    await rm(missingEntry.entrypointPath);
    const entryResult = await resolveFolder(missingEntry.root);
    expect(entryResult.ok).toBe(false);
    if (!entryResult.ok) {
      expect(entryResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileMissing,
      );
    }

    const missingExtra = await createValidModule({
      extraFiles: { 'lib/extra.dll': 'extra' },
      manifestOverrides: {
        files: [
          {
            path: TEST_ENTRYPOINT,
            sha256: sha256Hex(Buffer.from('test-local-llm-engine-binary')),
          },
          { path: 'lib/extra.dll', sha256: sha256Hex('extra') },
        ],
      },
    });
    await rm(path.join(missingExtra.root, 'lib', 'extra.dll'));
    const extraResult = await resolveFolder(missingExtra.root);
    expect(extraResult.ok).toBe(false);
    if (!extraResult.ok) {
      expect(extraResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileMissing,
      );
    }
  });

  it('文件哈希不一致时返回 module_file_hash_mismatch', async () => {
    const module = await createValidModule();
    await writeFile(module.entrypointPath, 'tampered-engine-bytes', 'utf8');
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileHashMismatch,
      );
    }
  });

  it('拒绝把符号链接作为模块文件夹选择', async () => {
    const module = await createValidModule();
    const linkRoot = path.join(await makeTempRoot(), 'linked-module');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const created = await tryCreateSymlink(module.root, linkRoot, linkType);
    if (!created) {
      return;
    }
    const result = await resolveFolder(linkRoot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected,
      );
    }
  });

  it('拒绝模块文件路径上任意一段的符号链接', async () => {
    const outsideRoot = await makeTempRoot();
    const outsideDir = path.join(outsideRoot, 'outside');
    await mkdir(outsideDir, { recursive: true });
    const outsideEntry = path.join(outsideDir, 'engine.exe');
    await writeFile(outsideEntry, Buffer.from('test-local-llm-engine-binary'));

    // 优先尝试直接为入口文件建立符号链接
    const fileLinkModule = await createValidModule();
    await rm(fileLinkModule.entrypointPath);
    const fileLinkCreated = await tryCreateSymlink(
      outsideEntry,
      fileLinkModule.entrypointPath,
      'file',
    );
    if (fileLinkCreated) {
      const fileResult = await resolveFolder(fileLinkModule.root);
      expect(fileResult.ok).toBe(false);
      if (!fileResult.ok) {
        expect(fileResult.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected,
        );
      }
      return;
    }

    // 文件符号链接不可用时，回退为入口所在目录的目录联接
    const junctionModule = await createValidModule({
      manifestOverrides: {
        entrypoint: 'linked/engine.exe',
        files: [
          {
            path: 'linked/engine.exe',
            sha256: sha256Hex(Buffer.from('test-local-llm-engine-binary')),
          },
        ],
      },
    });
    await rm(path.join(junctionModule.root, 'linked'), {
      recursive: true,
      force: true,
    });
    const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
    const dirLinkCreated = await tryCreateSymlink(
      outsideDir,
      path.join(junctionModule.root, 'linked'),
      dirLinkType,
    );
    if (!dirLinkCreated) {
      return;
    }
    const dirResult = await resolveFolder(junctionModule.root);
    expect(dirResult.ok).toBe(false);
    if (!dirResult.ok) {
      expect(dirResult.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected,
      );
    }
  });

  it('拒绝清单或签名文件本身是符号链接', async () => {
    const module = await createValidModule();
    const outsideRoot = await makeTempRoot();
    const outsideManifest = path.join(outsideRoot, 'outside-manifest.json');
    const manifestBytes = await readFile(module.manifestPath);
    await writeFile(outsideManifest, manifestBytes);
    await rm(module.manifestPath);
    const created = await tryCreateSymlink(
      outsideManifest,
      module.manifestPath,
      'file',
    );
    if (!created) {
      return;
    }
    const result = await resolveFolder(module.root);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe(
        LOCAL_LLM_FAULT_CODES.moduleFileSymlinkRejected,
      );
    }
  });

  it.each([
    {
      name: '相对选择路径',
      selection: { kind: 'folder', path: 'relative/module' },
    },
    {
      name: 'NUL 选择路径',
      selection: { kind: 'folder', path: 'C:/module\u0000evil' },
    },
    {
      name: '包含点段的选择路径',
      selection: { kind: 'folder', path: 'C:/module/../evil' },
    },
  ])(
    '选择对象为$name时返回 module_selection_invalid',
    async ({ selection }) => {
      const result = await resolveLocalLlmModule({
        selection: selection as LocalLlmModuleSelection,
        trustedPublicKeys,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe(
          LOCAL_LLM_FAULT_CODES.moduleSelectionInvalid,
        );
      }
    },
  );
});
