/**
 * @jest-environment node
 */
// info 插件配置存储测试：schema 登记 / 面板数据 / 校验失败不落盘 / 保存成功 / 卸载清理。
jest.mock('electron-store', () => {
  /** 内存版 store（替代 electron-store 的磁盘实现） */
  return class MemoryStore {
    /** 内存数据 */
    private data: Record<string, unknown> = {};

    /** 读取单键 */
    get(key: string): unknown {
      return this.data[key];
    }

    /** 写入单键 */
    set(key: string, value: unknown): void {
      this.data[key] = value;
    }
  };
});

import Schema from '@deepseek-ai/schemastery';
import {
  clearPluginConfig,
  getPluginConfigPanel,
  readPluginConfig,
  registerPluginConfigSchema,
  savePluginConfig,
} from '../pluginConfigStore';

/** 测试用插件目录（不落真实磁盘，仅作配置键） */
const INSTALL_DIR = process.platform === 'win32' ? 'C:\\tmp\\demo-plugin' : '/tmp/demo-plugin';

afterEach(() => {
  clearPluginConfig(INSTALL_DIR);
});

describe('pluginConfigStore', () => {
  it('未登记 schema 时面板返回空字段且无错误', async () => {
    const panel = await getPluginConfigPanel(INSTALL_DIR);
    expect(panel.fields).toEqual([]);
    expect(panel.errors).toEqual([]);
  });

  it('登记 schema 后面板返回字段元数据与默认值合并结果', async () => {
    registerPluginConfigSchema(
      INSTALL_DIR,
      Schema.object({
        allowParallel: Schema.boolean().default(true),
        limit: Schema.number().default(3),
      }),
    );
    const panel = await getPluginConfigPanel(INSTALL_DIR);
    expect(panel.fields.map((field) => field.key).sort()).toEqual(['allowParallel', 'limit']);
    expect(panel.values).toMatchObject({ allowParallel: true, limit: 3 });
  });

  it('校验失败时不落盘且返回错误', async () => {
    registerPluginConfigSchema(
      INSTALL_DIR,
      Schema.object({ count: Schema.number().required() }),
    );
    const saved = await savePluginConfig(INSTALL_DIR, { count: 'bad' });
    expect(saved.ok).toBe(false);
    expect(saved.errors.length).toBeGreaterThan(0);
    expect(readPluginConfig(INSTALL_DIR)).toEqual({});
  });

  it('校验通过时保存配置并可读回', async () => {
    registerPluginConfigSchema(
      INSTALL_DIR,
      Schema.object({ count: Schema.number().default(1) }),
    );
    const saved = await savePluginConfig(INSTALL_DIR, { count: 7 });
    expect(saved.ok).toBe(true);
    expect(readPluginConfig(INSTALL_DIR)).toMatchObject({ count: 7 });
  });

  it('clearPluginConfig 清空配置与 schema 登记', async () => {
    registerPluginConfigSchema(
      INSTALL_DIR,
      Schema.object({ count: Schema.number().default(1) }),
    );
    await savePluginConfig(INSTALL_DIR, { count: 2 });
    clearPluginConfig(INSTALL_DIR);
    expect(readPluginConfig(INSTALL_DIR)).toEqual({});
    expect((await getPluginConfigPanel(INSTALL_DIR)).fields).toEqual([]);
  });
});
