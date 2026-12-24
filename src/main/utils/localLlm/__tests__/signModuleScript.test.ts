/**
 * 本地 LLM 模块签名脚本冒烟测试：生成清单、签名字节并交给运行时解析器校验。
 *
 * @jest-environment node
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LOCAL_LLM_FAULT_CODES } from '../../../../shared/localLlm/contracts';
import { validateLocalLlmModuleManifest } from '../../../../shared/localLlm/validation';
import { resolveLocalLlmModule } from '../LocalLlmModuleResolver';
import { verifyLocalLlmManifestSignature } from '../moduleSignature';
import { createTestModuleKey, getTestHostProfile, type TestModuleKey } from './helpers/moduleFixture';

// 签名脚本的绝对路径
const SCRIPT_PATH = path.resolve(__dirname, '../../../../../scripts/local-llm/sign-module.mjs');

// 签名使用的 keyId
const KEY_ID = 'test-signing-key';

// 测试使用的 Ed25519 密钥
const key: TestModuleKey = createTestModuleKey(KEY_ID);

// 用例创建的临时目录，结束后统一清理
const tempRoots: string[] = [];

// 创建临时目录并记录以便清理
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-sign-script-'));
  tempRoots.push(root);
  return root;
}

// 计算测试文件的 sha256 十六进制摘要
function sha256Hex(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

// 运行签名脚本并返回同步执行结果
function runScript(args: string[]): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    timeout: 30000,
  });
}

// 创建含可执行文件、运行库与数据目录的临时模块
async function createFakeModule(root: string): Promise<void> {
  await mkdir(path.join(root, 'bin'), { recursive: true });
  await mkdir(path.join(root, 'share'), { recursive: true });
  await mkdir(path.join(root, 'models'), { recursive: true });
  await mkdir(path.join(root, 'logs'), { recursive: true });
  await mkdir(path.join(root, 'notes'), { recursive: true });
  await writeFile(path.join(root, 'bin', 'engine.mjs'), 'console.log("handshake");\n', 'utf8');
  await writeFile(path.join(root, 'share', 'runtime.dll'), 'fake-runtime-binary', 'utf8');
  await writeFile(path.join(root, 'models', 'weights.gguf'), 'runtime-model-data', 'utf8');
  await writeFile(path.join(root, 'logs', 'engine.log'), 'runtime-log-data', 'utf8');
  await writeFile(path.join(root, 'notes', 'private.txt'), 'not-signed', 'utf8');
}

// 构造签名脚本的必填参数
function buildSignArgs(input: {
  root: string;
  privateKeyPath: string;
  hostPlatform: string;
  hostArch: string;
}): string[] {
  return [
    '--module-dir',
    input.root,
    '--module-id',
    'test.local-llm',
    '--module-version',
    '1.2.3',
    '--platform',
    input.hostPlatform,
    '--arch',
    input.hostArch,
    '--entrypoint',
    'bin/engine.mjs',
    '--key-id',
    KEY_ID,
    '--private-key',
    input.privateKeyPath,
    '--exclude',
    'notes',
  ];
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('scripts/local-llm/sign-module.mjs', () => {
  it('生成可验签、可解析的清单并排除清单、签名与数据目录', async () => {
    const root = await makeTempRoot();
    const host = getTestHostProfile();
    const privateKeyPath = path.join(root, 'dev signing key.pem');
    await writeFile(
      privateKeyPath,
      key.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      'utf8',
    );
    const moduleRoot = path.join(root, 'module');
    await createFakeModule(moduleRoot);
    const args = buildSignArgs({
      root: moduleRoot,
      privateKeyPath,
      hostPlatform: host.platform,
      hostArch: host.arch,
    });
    const firstRun = runScript(args);
    expect(firstRun.status).toBe(0);
    expect(String(firstRun.stdout)).toContain('已写入清单');
    expect(String(firstRun.stdout)).not.toContain('PRIVATE KEY');
    expect(String(firstRun.stderr)).not.toContain('PRIVATE KEY');
    const manifestPath = path.join(moduleRoot, 'local-llm-module.json');
    const signaturePath = path.join(moduleRoot, 'local-llm-module.sig.json');
    const manifestBytes = await readFile(manifestPath);
    const manifestText = manifestBytes.toString('utf8');
    const signatureText = await readFile(signaturePath, 'utf8');
    const parsedManifest = JSON.parse(manifestText) as { files: Array<{ path: string; sha256: string }> };
    expect(parsedManifest.files.map((file) => file.path)).toEqual([
      'bin/engine.mjs',
      'share/runtime.dll',
    ]);
    expect(parsedManifest.files[0]?.sha256).toBe(
      sha256Hex(await readFile(path.join(moduleRoot, 'bin', 'engine.mjs'))),
    );
    expect(manifestText.endsWith('\n')).toBe(true);
    expect(validateLocalLlmModuleManifest(JSON.parse(manifestText)).ok).toBe(true);
    const verified = verifyLocalLlmManifestSignature({
      manifestBytes,
      signatureText,
      trustedPublicKeys: { [KEY_ID]: key.publicKeyPem },
    });
    expect(verified.ok).toBe(true);
    const resolved = await resolveLocalLlmModule({
      selection: { kind: 'folder', path: moduleRoot },
      trustedPublicKeys: { [KEY_ID]: key.publicKeyPem },
    });
    expect(resolved.ok).toBe(true);
    const secondRun = runScript(args);
    expect(secondRun.status).toBe(0);
    expect(await readFile(manifestPath)).toEqual(manifestBytes);
    await writeFile(path.join(moduleRoot, 'share', 'runtime.dll'), 'tampered', 'utf8');
    const tampered = await resolveLocalLlmModule({
      selection: { kind: 'folder', path: moduleRoot },
      trustedPublicKeys: { [KEY_ID]: key.publicKeyPem },
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) {
      expect(tampered.fault.code).toBe(LOCAL_LLM_FAULT_CODES.moduleFileHashMismatch);
    }
  });

  it('帮助与错误处理：缺少必填参数或私钥非法时非零退出', async () => {
    const help = runScript(['--help']);
    expect(help.status).toBe(0);
    expect(String(help.stdout)).toContain('用法');
    const missing = runScript([]);
    expect(missing.status).toBe(1);
    expect(String(missing.stderr)).toContain('缺少必填参数');
    const root = await makeTempRoot();
    const host = getTestHostProfile();
    const moduleRoot = path.join(root, 'module');
    await createFakeModule(moduleRoot);
    const invalidKeyPath = path.join(root, 'invalid-key.pem');
    await writeFile(invalidKeyPath, 'not-a-private-key', 'utf8');
    const invalidKey = runScript(
      buildSignArgs({
        root: moduleRoot,
        privateKeyPath: invalidKeyPath,
        hostPlatform: host.platform,
        hostArch: host.arch,
      }),
    );
    expect(invalidKey.status).toBe(1);
    expect(String(invalidKey.stderr)).toContain('私钥');
    expect(String(invalidKey.stderr)).not.toContain('not-a-private-key');
  });
});
