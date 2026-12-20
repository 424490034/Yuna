/**
 * Super Agent 模块解析测试：正常签名模块、哈希篡改、未知公钥与 unsafe path。
 * @jest-environment node
 */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SUPER_AGENT_MODULE_MANIFEST_FILE,
  SUPER_AGENT_MODULE_SIGNATURE_FILE,
} from '../../../../shared/superAgent/contracts';
import { resolveSuperAgentModule } from '../SuperAgentModuleResolver';

// 写入测试模块并返回目录、公私钥
async function createModule(): Promise<{
  dir: string;
  trusted: Record<string, string>;
  manifestText: string;
}> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'super-agent-module-'));
  await fs.promises.mkdir(path.join(dir, 'bin'), { recursive: true });
  const exe = Buffer.from('fake-osa-server-binary');
  await fs.promises.writeFile(path.join(dir, 'bin', 'osa-server.exe'), exe);
  const manifest = {
    kind: 'yuna-super-agent-module',
    schemaVersion: 1,
    moduleId: 'dev.yuna.super-agent',
    moduleVersion: '19.4.1',
    hostProtocol: { min: 1, max: 1 },
    platform: process.platform,
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    entrypoint: 'bin/osa-server.exe',
    files: [
      {
        path: 'bin/osa-server.exe',
        sha256: createHash('sha256').update(exe).digest('hex'),
      },
    ],
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  await fs.promises.writeFile(path.join(dir, SUPER_AGENT_MODULE_MANIFEST_FILE), manifestText);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const signature = sign(null, Buffer.from(manifestText), privateKey).toString('base64');
  await fs.promises.writeFile(
    path.join(dir, SUPER_AGENT_MODULE_SIGNATURE_FILE),
    JSON.stringify({ algorithm: 'ed25519', keyId: 'test-key', signature }),
  );
  return { dir, trusted: { 'test-key': publicPem }, manifestText };
}

describe('resolveSuperAgentModule', () => {
  it('校验清单、签名、文件哈希并返回入口', async () => {
    const module = await createModule();
    try {
      const result = await resolveSuperAgentModule({
        selection: { kind: 'folder', path: module.dir },
        trustedPublicKeys: module.trusted,
        host: { platform: process.platform, arch: process.arch },
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.manifest.moduleVersion).toBe('19.4.1');
        expect(result.value.entrypointPath.endsWith('osa-server.exe')).toBe(true);
        expect(result.value.keyId).toBe('test-key');
      }
    } finally {
      await fs.promises.rm(module.dir, { recursive: true, force: true });
    }
  });

  it('文件被篡改时拒绝', async () => {
    const module = await createModule();
    try {
      await fs.promises.writeFile(path.join(module.dir, 'bin', 'osa-server.exe'), 'tampered');
      const result = await resolveSuperAgentModule({
        selection: { kind: 'folder', path: module.dir },
        trustedPublicKeys: module.trusted,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe('module_file_hash_mismatch');
      }
    } finally {
      await fs.promises.rm(module.dir, { recursive: true, force: true });
    }
  });

  it('未知 keyId 时拒绝', async () => {
    const module = await createModule();
    try {
      const result = await resolveSuperAgentModule({
        selection: { kind: 'folder', path: module.dir },
        trustedPublicKeys: { other: module.trusted['test-key'] },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe('module_manifest_key_untrusted');
      }
    } finally {
      await fs.promises.rm(module.dir, { recursive: true, force: true });
    }
  });
});
