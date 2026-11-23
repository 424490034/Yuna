/**
 * @jest-environment node
 */
import {
  access,
  readFile,
  mkdtemp,
  cp,
  rm,
  appendFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { initPlugin } from '../../../tools/plugin-cli/src/init';
import { generateKeyPair } from '../../../tools/plugin-cli/src/keygen';
import { packagePlugin } from '../../../tools/plugin-cli/src/package';
import { signPlugin } from '../../../tools/plugin-cli/src/sign';
import { validatePlugin } from '../../../tools/plugin-cli/src/validate';
import { parseTrustedKeys } from '../core/plugins/signature';
import {
  readHeadlessPluginPackage,
  removePackageDirectory,
} from '../core/plugins/package';
import type { PluginHookHandler } from '../../../tools/download-plugin-sdk/src';

/** 示例插件目录 */
const EXAMPLE_DIR = path.join(
  process.cwd(),
  'examples/download-plugins/hello-world',
);

/** 记录脚本注册结果 */
interface RegisteredScript {
  /** 钩子名称 */
  hooks: string[];
  /** 命令标识 */
  commands: string[];
}

/**
 * 在受限上下文执行插件脚本
 * @param source 脚本内容
 * @returns 注册结果
 */
const runPluginScript = (source: string): RegisteredScript => {
  const registered: RegisteredScript = { hooks: [], commands: [] };
  const sandbox = {
    yuna: {
      registerHook: (name: string, _handler: PluginHookHandler) => {
        registered.hooks.push(name);
      },
      commands: {
        register: (id: string) => {
          registered.commands.push(id);
        },
      },
      log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    },
  };
  vm.runInNewContext(source, sandbox, { timeout: 5_000 });
  return registered;
};

describe('插件 SDK 与 Headless 安装验证', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-headless-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('脚手架生成的脚本可在受限上下文执行', async () => {
    const directory = path.join(root, 'runtime-plugin');
    initPlugin({ directory, template: 'command' });
    const source = await readFile(path.join(directory, 'main.js'), 'utf8');
    const registered = runPluginScript(source);
    expect(registered.hooks).toEqual(['beforeCreate']);
    expect(registered.commands).toEqual(['hello']);
  });

  it('仓库示例插件可校验、可复现打包并在 Headless 验签通过', async () => {
    const directory = path.join(root, 'hello-world');
    await cp(EXAMPLE_DIR, directory, { recursive: true });
    const report = await validatePlugin(directory);
    expect(report.ok).toBe(true);
    expect(report.id).toBe('example.hello-world');

    generateKeyPair({ directory, keyId: 'example-key' });
    const digest = signPlugin({
      directory,
      keyFile: path.join(directory, 'private-key.pem'),
      keyId: 'example-key',
    });
    const signed = await validatePlugin(directory, {
      trustedKeysFile: path.join(directory, 'trusted-keys.json'),
    });
    expect(signed.signature).toBe('verified');
    expect(signed.digest).toBe(digest);

    const first = await packagePlugin({
      directory,
      output: path.join(root, 'first.yunaext'),
    });
    const second = await packagePlugin({
      directory,
      output: path.join(root, 'second.yunaext'),
    });
    expect(first.digest).toBe(second.digest);
    expect(
      Buffer.from(await readFile(first.outputPath)).equals(
        Buffer.from(await readFile(second.outputPath)),
      ),
    ).toBe(true);

    const trustedKeys = parseTrustedKeys(
      JSON.parse(
        await readFile(path.join(directory, 'trusted-keys.json'), 'utf8'),
      ) as unknown,
    );
    const staged = await readHeadlessPluginPackage({
      sourcePath: first.outputPath,
      stagingRoot: path.join(root, 'staging-archive'),
      signature: { required: true, trustedKeys },
    });
    expect(staged.signatureStatus).toBe('verified');
    expect(staged.signatureKeyId).toBe('example-key');
    expect(staged.manifest.id).toBe('example.hello-world');
    expect(staged.manifest.version).toBe('1.0.0');
    await removePackageDirectory(staged.stagingDir);
  });

  it('含开发密钥与信任文件的签名目录可被 Headless 直接安装验签', async () => {
    const directory = path.join(root, 'signed-directory');
    await cp(EXAMPLE_DIR, directory, { recursive: true });
    generateKeyPair({ directory, keyId: 'example-key' });
    const digest = signPlugin({
      directory,
      keyFile: path.join(directory, 'private-key.pem'),
      keyId: 'example-key',
    });
    await access(path.join(directory, 'private-key.pem'));
    await access(path.join(directory, 'trusted-keys.json'));
    const trustedKeys = parseTrustedKeys(
      JSON.parse(
        await readFile(path.join(directory, 'trusted-keys.json'), 'utf8'),
      ) as unknown,
    );

    const staged = await readHeadlessPluginPackage({
      sourcePath: directory,
      stagingRoot: path.join(root, 'staging-directory'),
      signature: { required: true, trustedKeys },
    });

    expect(staged.sourceType).toBe('directory');
    expect(staged.signatureStatus).toBe('verified');
    expect(staged.signatureKeyId).toBe('example-key');
    expect(staged.digest).toBe(digest);
    await expect(
      access(path.join(staged.stagingDir, 'private-key.pem')),
    ).rejects.toThrow();
    await expect(
      access(path.join(staged.stagingDir, 'trusted-keys.json')),
    ).rejects.toThrow();
    await removePackageDirectory(staged.stagingDir);
  });

  it('签名后文件被篡改时 Headless 拒绝安装', async () => {
    const directory = path.join(root, 'tampered');
    await cp(EXAMPLE_DIR, directory, { recursive: true });
    generateKeyPair({ directory, keyId: 'example-key' });
    signPlugin({
      directory,
      keyFile: path.join(directory, 'private-key.pem'),
      keyId: 'example-key',
    });
    const trustedKeys = parseTrustedKeys(
      JSON.parse(
        await readFile(path.join(directory, 'trusted-keys.json'), 'utf8'),
      ) as unknown,
    );
    await appendFile(path.join(directory, 'main.js'), '\n// tampered\n', 'utf8');
    await expect(
      readHeadlessPluginPackage({
        sourcePath: directory,
        stagingRoot: path.join(root, 'staging-tampered'),
        signature: { required: true, trustedKeys },
      }),
    ).rejects.toThrow(/签名/);
  });
});
