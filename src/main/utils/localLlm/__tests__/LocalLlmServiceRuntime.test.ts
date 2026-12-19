/**
 * 本地 LLM 服务运行时接线的受信公钥注入测试。
 *
 * @jest-environment node
 */

import { sign } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(),
    getAppPath: jest.fn(),
    isPackaged: false,
  },
}));

import type { CreateLocalLlmServiceOptions, LocalLlmService } from '../LocalLlmService';
import { createLocalLlmRuntimeService } from '../LocalLlmServiceRuntime';
import { verifyLocalLlmManifestSignature } from '../moduleSignature';
import { createTestModuleKey } from './helpers/moduleFixture';

// 测试使用的模块清单原始字节
const MANIFEST_BYTES = Buffer.from('{\n  "moduleId": "test.local-llm"\n}\n', 'utf8');

// 测试使用的 Ed25519 密钥
const key = createTestModuleKey('runtime-key');

// 用例创建的临时目录，结束后统一清理
const tempRoots: string[] = [];

// 创建临时目录并记录以便清理
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-runtime-'));
  tempRoots.push(root);
  return root;
}

// 构造受信公钥资源文本
function buildResourceText(): string {
  return JSON.stringify({
    version: 1,
    description: '开发验收公钥',
    keys: [{ keyId: key.keyId, publicKey: key.publicKeyPem }],
  });
}

// 创建服务工厂的记录器，返回传入的假服务对象
function createServiceCapture(): {
  calls: CreateLocalLlmServiceOptions[];
  createService: (options: CreateLocalLlmServiceOptions) => LocalLlmService;
} {
  const calls: CreateLocalLlmServiceOptions[] = [];
  const fakeService = {} as LocalLlmService;
  return {
    calls,
    createService: (options) => {
      calls.push(options);
      return fakeService;
    },
  };
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('createLocalLlmRuntimeService', () => {
  it('开发态从 appPath/resources 加载受信公钥并注入服务', async () => {
    const root = await makeTempRoot();
    const appPath = path.join(root, 'app');
    const userDataDir = path.join(root, 'user-data');
    await mkdir(path.join(appPath, 'resources', 'local-llm'), { recursive: true });
    await writeFile(
      path.join(appPath, 'resources', 'local-llm', 'trusted-keys.json'),
      buildResourceText(),
      'utf8',
    );
    const capture = createServiceCapture();
    createLocalLlmRuntimeService({
      userDataDir,
      isPackaged: false,
      appPath,
      createService: capture.createService,
    });
    expect(capture.calls).toHaveLength(1);
    const options = capture.calls[0];
    expect(options.userDataDir).toBe(userDataDir);
    expect(options.trustedPublicKeys).toEqual({ [key.keyId]: key.publicKeyPem.trim() });
    const verified = verifyLocalLlmManifestSignature({
      manifestBytes: MANIFEST_BYTES,
      signatureText: JSON.stringify({
        algorithm: 'ed25519',
        keyId: key.keyId,
        signature: sign(null, MANIFEST_BYTES, key.privateKey).toString('base64'),
      }),
      trustedPublicKeys: options.trustedPublicKeys ?? {},
    });
    expect(verified.ok).toBe(true);
  });

  it('打包态从 process.resourcesPath/resources 加载受信公钥', async () => {
    const root = await makeTempRoot();
    const appPath = path.join(root, 'app');
    const resourcesPath = path.join(root, 'resources-root');
    await mkdir(appPath, { recursive: true });
    await mkdir(path.join(resourcesPath, 'resources', 'local-llm'), { recursive: true });
    await writeFile(
      path.join(resourcesPath, 'resources', 'local-llm', 'trusted-keys.json'),
      buildResourceText(),
      'utf8',
    );
    const capture = createServiceCapture();
    createLocalLlmRuntimeService({
      userDataDir: path.join(root, 'user-data'),
      isPackaged: true,
      appPath,
      resourcesPath,
      createService: capture.createService,
    });
    expect(capture.calls[0]?.trustedPublicKeys).toEqual({
      [key.keyId]: key.publicKeyPem.trim(),
    });
  });

  it('资源缺失或非法时注入空表且不影响服务创建', async () => {
    const root = await makeTempRoot();
    const missingAppPath = path.join(root, 'missing-app');
    const captureForMissing = createServiceCapture();
    createLocalLlmRuntimeService({
      userDataDir: path.join(root, 'user-data'),
      isPackaged: false,
      appPath: missingAppPath,
      createService: captureForMissing.createService,
    });
    expect(captureForMissing.calls).toHaveLength(1);
    expect(captureForMissing.calls[0]?.trustedPublicKeys).toEqual({});
    const invalidAppPath = path.join(root, 'invalid-app');
    await mkdir(path.join(invalidAppPath, 'resources', 'local-llm'), { recursive: true });
    await writeFile(
      path.join(invalidAppPath, 'resources', 'local-llm', 'trusted-keys.json'),
      '{"version": 1, "keys": [',
      'utf8',
    );
    const captureForInvalid = createServiceCapture();
    createLocalLlmRuntimeService({
      userDataDir: path.join(root, 'user-data'),
      isPackaged: false,
      appPath: invalidAppPath,
      createService: captureForInvalid.createService,
    });
    expect(captureForInvalid.calls[0]?.trustedPublicKeys).toEqual({});
  });
});
