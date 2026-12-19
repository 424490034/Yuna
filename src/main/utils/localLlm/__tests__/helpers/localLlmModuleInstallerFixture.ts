/**
 * 本地 LLM 模块安装器测试夹具：生成受信分发清单与最小解析结果。
 */

import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  LOCAL_LLM_MODULE_KIND,
  LOCAL_LLM_MODULE_SCHEMA_VERSION,
  type ResolvedLocalLlmModule,
} from '../../../../../shared/localLlm/contracts';
import type {
  LocalLlmModuleDistribution,
  LocalLlmModuleDistributionEntry,
  LocalLlmModuleInstallerHost,
} from '../../LocalLlmModuleDistribution';

// 测试使用的模块标识
export const TEST_MODULE_ID = 'test-module';

// 测试使用的模块版本
export const TEST_MODULE_VERSION = '1.0.0';

// 测试使用的宿主平台与架构
export const TEST_HOST: LocalLlmModuleInstallerHost = { platform: 'win32', arch: 'x64' };

// 测试使用的入口相对路径
export const TEST_ENTRYPOINT = 'bin/engine.bin';

// 测试文件描述：内容用于计算 sha256，urls 缺省时生成一个测试镜像地址
export interface TestFileSpec {
  // 模块根目录内的相对路径
  path: string;
  // 下载后写入的文本内容
  content: string;
  // 可选的镜像 URL 列表
  urls?: readonly string[];
  // 可选的自定义期望哈希，用于构造哈希不一致场景
  sha256?: string;
}

// 计算文本或字节内容的 sha256 十六进制值
export function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

// 生成测试使用的默认镜像地址
export function defaultFileUrl(filePath: string): string {
  return `https://downloads.example.test/${filePath}`;
}

// 读取测试文件配置的镜像地址列表
export function testFileUrls(file: TestFileSpec): readonly string[] {
  return file.urls ?? [defaultFileUrl(file.path)];
}

// 构造受信分发清单，支持覆盖模块标识、版本、平台或架构
export function makeDistribution(
  files: readonly TestFileSpec[],
  overrides: Partial<LocalLlmModuleDistributionEntry> = {},
): LocalLlmModuleDistribution {
  return {
    schemaVersion: 1,
    entries: [
      {
        moduleId: TEST_MODULE_ID,
        moduleVersion: TEST_MODULE_VERSION,
        platform: TEST_HOST.platform,
        arch: TEST_HOST.arch,
        files: files.map((file) => ({
          path: file.path,
          sha256: file.sha256 ?? sha256Hex(file.content),
          urls: [...testFileUrls(file)],
        })),
        ...overrides,
      },
    ],
  };
}

// 构造指定 selection 对应的最小已解析模块，供验证端口 stub 使用
export function makeResolvedModule(selection: {
  kind: 'folder' | 'file' | 'manifest';
  path: string;
}): ResolvedLocalLlmModule {
  // 解析结果中的模块根目录
  const moduleRoot = selection.path;
  return {
    selection,
    moduleRoot,
    manifestPath: path.join(moduleRoot, 'local-llm-module.json'),
    manifestSha256: 'a'.repeat(64),
    manifest: {
      kind: LOCAL_LLM_MODULE_KIND,
      schemaVersion: LOCAL_LLM_MODULE_SCHEMA_VERSION,
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
      hostProtocol: { min: 1, max: 1 },
      platform: TEST_HOST.platform,
      arch: TEST_HOST.arch,
      entrypoint: TEST_ENTRYPOINT,
      files: [{ path: TEST_ENTRYPOINT, sha256: 'b'.repeat(64) }],
      dataLayout: { modelsDir: 'models', logsDir: 'logs' },
    },
    entrypointPath: path.join(moduleRoot, TEST_ENTRYPOINT),
    keyId: 'test-key',
  };
}
