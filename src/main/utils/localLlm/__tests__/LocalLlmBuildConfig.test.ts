/**
 * 自定义 llama.cpp 构建配置读写与 llama-server 解析测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readModelBuildConfig,
  readLlamaBuildConfig,
  resolveLlamaServer,
  writeModelBuildConfig,
  writeLlamaBuildConfig,
} from '../LocalLlmBuildConfig';

describe('LocalLlmBuildConfig', () => {
  it('写入、读取并删除自定义构建目录配置', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-build-'));
    try {
      await writeLlamaBuildConfig(root, { directory: 'D:\\llama-build' });
      expect(await readLlamaBuildConfig(root)).toEqual({ directory: 'D:\\llama-build' });
      await writeLlamaBuildConfig(root, null);
      expect(await readLlamaBuildConfig(root)).toBeNull();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('解析目录或 bin 下的 llama-server 可执行文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-build-'));
    try {
      expect(resolveLlamaServer(root)).toBeNull();
      const exeName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
      const direct = path.join(root, exeName);
      await fs.promises.writeFile(direct, 'binary');
      expect(resolveLlamaServer(root)).toBe(direct);
      await fs.promises.rm(direct);
      await fs.promises.mkdir(path.join(root, 'bin'));
      const binExe = path.join(root, 'bin', exeName);
      await fs.promises.writeFile(binExe, 'binary');
      expect(resolveLlamaServer(root)).toBe(binExe);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('读写模型级固定构建映射并过滤非法值', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-build-'));
    try {
      await writeModelBuildConfig(root, { 'model-a': 'D:\\build-a', 'model-b': 'D:\\build-b' });
      expect(await readModelBuildConfig(root)).toEqual({
        'model-a': 'D:\\build-a',
        'model-b': 'D:\\build-b',
      });
      await fs.promises.writeFile(
        path.join(root, 'model-builds.json'),
        JSON.stringify({ 'model-a': 123, 'model-b': 'D:\\build-b' }),
      );
      expect(await readModelBuildConfig(root)).toEqual({ 'model-b': 'D:\\build-b' });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
