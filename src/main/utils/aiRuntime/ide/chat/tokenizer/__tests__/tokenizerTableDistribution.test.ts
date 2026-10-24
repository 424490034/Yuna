/**
 * 词表分发路径测试（W2.4）
 *
 * 验证安装包 resources 目录优先于仓库缓存目录。
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveTokenizerTableDir, TOKENIZER_TABLE_DIR_ENV } from '../tokenizerTableCore';

/** 进程上可选的 Electron resourcesPath 字段 */
type ProcessWithResources = NodeJS.Process & { resourcesPath?: string };

describe('词表分发路径', () => {
  it('安装包 resources 优先于仓库缓存', () => {
    const resources = mkdtempSync(path.join(tmpdir(), 'tokenizer-resources-'));
    const tablesDir = path.join(resources, 'tokenizer-tables');
    mkdirSync(tablesDir);
    const proc = process as ProcessWithResources;
    const originalResources = proc.resourcesPath;
    const originalEnv = process.env[TOKENIZER_TABLE_DIR_ENV];
    delete process.env[TOKENIZER_TABLE_DIR_ENV];
    Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true });
    try {
      expect(resolveTokenizerTableDir()).toBe(tablesDir);
    } finally {
      if (originalResources === undefined) {
        Object.defineProperty(process, 'resourcesPath', { value: undefined, configurable: true });
      } else {
        Object.defineProperty(process, 'resourcesPath', {
          value: originalResources,
          configurable: true,
        });
      }
      if (originalEnv !== undefined) {
        process.env[TOKENIZER_TABLE_DIR_ENV] = originalEnv;
      }
      rmSync(resources, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });

  it('环境变量覆盖优先于安装包目录', () => {
    const custom = mkdtempSync(path.join(tmpdir(), 'tokenizer-custom-'));
    const originalEnv = process.env[TOKENIZER_TABLE_DIR_ENV];
    process.env[TOKENIZER_TABLE_DIR_ENV] = custom;
    try {
      expect(resolveTokenizerTableDir()).toBe(path.resolve(custom));
    } finally {
      if (originalEnv === undefined) {
        delete process.env[TOKENIZER_TABLE_DIR_ENV];
      } else {
        process.env[TOKENIZER_TABLE_DIR_ENV] = originalEnv;
      }
      rmSync(custom, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });
});
