// src/main/utils/nodeServer/store/ai/__tests__/binaryPreference.test.ts
import path from 'path';
import os from 'os';
import fs from 'fs';
import { KnexDatabase } from '../../../../../utils/sqlite3/knex';
import { BinaryPreferenceStore } from '../binaryPreference';
// info 顶部静态 import：触发 CodeCliStore 单例构造并注册建表回调（须在 beforeAll KnexDatabase.connect() 之前）
import { CodeCliStore } from '../codeCli';
import { CodeCli } from '../../../../../../shared/types/codeCli';
import type { CustomToolDefinition } from '../../../../../../shared/types/binary';
import type { CodeCliToolState } from '../../../../../../shared/types/codeCli';

// info 测试隔离：将 SQLite 落盘路径重定向到系统临时目录
// info ① 避免测试写入/污染真实开发库（默认 C:\ProgramData\YuanPlatform-Dev\databaseFolder）
// info ② 规避 TRAE 沙箱对 ProgramData 目录写入的 EPERM 拦截（仅改存储位置，CRUD 逻辑全为真实 SQLite）
jest.mock('../../../../../config/folderAssets', () => {
  const actual = jest.requireActual('../../../../../config/folderAssets');
  return {
    ...actual,
    DATABASE_PATH: jest.requireActual('path').join(jest.requireActual('os').tmpdir(), 'yuan-platform-binary-pref-test'),
  };
});

// info 测试专用 DB 目录（与上方 jest.mock 保持一致）
const TEST_DB_DIR = path.join(os.tmpdir(), 'yuan-platform-binary-pref-test');

describe('BinaryPreferenceStore', () => {
  // info 与主进程启动一致：先清空并初始化 SQLite 连接（触发 store 建表注册），否则 querySql 抛 not have database
  beforeAll(async () => {
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DB_DIR, { recursive: true });
    await KnexDatabase.connect();
  });

  it('query 默认返回空数据结构', async () => {
    const result = await BinaryPreferenceStore.query();
    expect(result.customTools).toEqual([]);
    expect(result.toolStates).toEqual({});
  });

  it('setCustomTools 写入后可读回', async () => {
    const tool: CustomToolDefinition = { name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.0.0' };
    await BinaryPreferenceStore.setCustomTools([tool]);
    const result = await BinaryPreferenceStore.query();
    expect(result.customTools).toEqual([tool]);
  });

  it('setToolState 写入后可读回', async () => {
    const state: CodeCliToolState = { providers: {}, current: null, installStatus: 'installed' };
    await BinaryPreferenceStore.setToolState('my-cli', state);
    const result = await BinaryPreferenceStore.query();
    expect(result.toolStates['my-cli']).toEqual(state);
  });

  it('reset 清空数据', async () => {
    await BinaryPreferenceStore.setCustomTools([{ name: 'x', tool: 'npm:x' }]);
    await BinaryPreferenceStore.reset();
    const result = await BinaryPreferenceStore.query();
    expect(result.customTools).toEqual([]);
  });

  it('migrateFromCodeCliStoreIfNeeded 首读迁移 CodeCliStore 数据', async () => {
    // info 先向 CodeCliStore 写入旧配置（reset 清空后确保迁移前 toolStates 为空）
    await CodeCliStore.saveConfigs({
      [CodeCli.CLAUDE_CODE]: { providers: {}, current: null, installStatus: 'installed', version: '1.2.3' },
    });
    await BinaryPreferenceStore.reset();
    await BinaryPreferenceStore.migrateFromCodeCliStoreIfNeeded();
    const result = await BinaryPreferenceStore.query();
    expect(result.toolStates['claude-code']).toBeDefined();
    expect(result.toolStates['claude-code'].version).toBe('1.2.3');
  });

  it('migrateFromCodeCliStoreIfNeeded 二次调用幂等跳过（guard 生效）', async () => {
    // info 清空后写入非 CodeCliStore 来源的标记 state，使 toolStates 非空
    await BinaryPreferenceStore.reset();
    await BinaryPreferenceStore.setToolState('marker', { providers: {}, current: null, installStatus: 'installed' });
    // info 让 CodeCliStore 有可迁移内容（若 guard 失效，二次迁移会用其覆盖 toolStates）
    await CodeCliStore.saveConfigs({
      [CodeCli.CLAUDE_CODE]: { providers: {}, current: null, installStatus: 'installed', version: '9.9.9' },
    });
    await BinaryPreferenceStore.migrateFromCodeCliStoreIfNeeded();
    const data = await BinaryPreferenceStore.query();
    // info guard 生效：marker 保留（不被覆盖），且 CodeCliStore 内容未被引入
    expect(data.toolStates['marker']).toBeDefined();
    expect(data.toolStates['claude-code']).toBeUndefined();
  });

  it('并发 setToolState 不互相覆盖（写队列串行化）', async () => {
    await Promise.all([
      BinaryPreferenceStore.setToolState('a', { providers: {}, current: null, installStatus: 'installed' }),
      BinaryPreferenceStore.setToolState('b', { providers: {}, current: null, installStatus: 'installed' }),
    ]);
    const result = await BinaryPreferenceStore.query();
    expect(result.toolStates['a']).toBeDefined();
    expect(result.toolStates['b']).toBeDefined();
  });
});
