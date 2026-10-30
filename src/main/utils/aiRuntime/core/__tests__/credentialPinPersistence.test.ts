/**
 * credentialPinPersistence 持久化钉存储适配器测试
 *
 * 覆盖：roundtrip（写入→新实例读取）/ 模拟进程重启读取 / 清除 / 脏数据兜底 / 禁用开关零写
 *
 * @jest-environment node
 */

// info 模拟 electron-store（共享内存 backing，new 多实例可见同一份数据，模拟磁盘持久化）
const storeData: Record<string, Record<string, unknown>> = {};
const storeCtorOptions: string[] = [];

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((options?: { name?: string }) => {
    const storeName = options?.name ?? 'default-store';
    storeCtorOptions.push(storeName);
    if (!(storeName in storeData)) {
      storeData[storeName] = {};
    }
    return {
      get: (key: string): unknown => storeData[storeName][key],
      set: (key: string, value: unknown): void => {
        storeData[storeName][key] = value;
      },
      delete: (key: string): void => {
        delete storeData[storeName][key];
      },
    };
  });
});

import {
  CREDENTIAL_PIN_DISABLE_ENV,
  pinServedAccount,
  type CredentialPinRecord,
} from '../credentialPinCore';
import { createPersistedCredentialPinStore } from '../credentialPinPersistence';
import { IDE_CREDENTIAL_PIN_GLOBAL_KEY } from '../credentialPinStore';

/** 重置模拟磁盘与进程级单例（用例间隔离） */
function resetPersistedState(): void {
  for (const key of Object.keys(storeData)) {
    delete storeData[key];
  }
  storeCtorOptions.length = 0;
  const container = globalThis as Record<string, unknown>;
  delete container[IDE_CREDENTIAL_PIN_GLOBAL_KEY];
}

/** 构造标准钉记录 */
function makeRecord(accountId: string): CredentialPinRecord {
  return { accountId, pinnedAt: 1000 };
}

describe('createPersistedCredentialPinStore roundtrip', () => {
  beforeEach(() => {
    resetPersistedState();
  });

  it('底层 store 以独立文件名构造（ide-yuna-credential-pin）', () => {
    createPersistedCredentialPinStore();
    expect(storeCtorOptions).toContain('ide-yuna-credential-pin');
  });

  it('写入后新适配器实例可读取同一记录', () => {
    const writer = createPersistedCredentialPinStore();
    writer.save('thread-1', makeRecord('acct-a'));
    const reader = createPersistedCredentialPinStore();
    expect(reader.load('thread-1')).toEqual(makeRecord('acct-a'));
  });

  it('清除（undefined）后新实例读取为 undefined', () => {
    const writer = createPersistedCredentialPinStore();
    writer.save('thread-1', makeRecord('acct-a'));
    writer.save('thread-1', undefined);
    const reader = createPersistedCredentialPinStore();
    expect(reader.load('thread-1')).toBeUndefined();
  });

  it('未写入的 threadId 读取为 undefined', () => {
    const store = createPersistedCredentialPinStore();
    expect(store.load('thread-missing')).toBeUndefined();
  });

  it('模拟进程重启（重置模块注册表与单例）后记录仍可恢复', () => {
    const writer = createPersistedCredentialPinStore();
    writer.save('thread-1', makeRecord('acct-a'));
    // info 模拟重启：共享 backing 相当于磁盘，单例重建后从磁盘回灌
    resetPersistedState();
    storeData['ide-yuna-credential-pin'] = {
      'thread-1': makeRecord('acct-a'),
    };
    const restarted = createPersistedCredentialPinStore();
    expect(restarted.load('thread-1')).toEqual(makeRecord('acct-a'));
  });
});

describe('持久化钉存储脏数据兜底', () => {
  beforeEach(() => {
    resetPersistedState();
    createPersistedCredentialPinStore();
  });

  it('记录非对象（字符串）时读取为 undefined', () => {
    storeData['ide-yuna-credential-pin']['thread-1'] = 'broken';
    expect(createPersistedCredentialPinStore().load('thread-1')).toBeUndefined();
  });

  it('记录为数组时读取为 undefined', () => {
    storeData['ide-yuna-credential-pin']['thread-1'] = [makeRecord('acct-a')];
    expect(createPersistedCredentialPinStore().load('thread-1')).toBeUndefined();
  });

  it('记录缺失 accountId 时读取为 undefined', () => {
    storeData['ide-yuna-credential-pin']['thread-1'] = { pinnedAt: 1000 };
    expect(createPersistedCredentialPinStore().load('thread-1')).toBeUndefined();
  });

  it('accountId 非字符串时读取为 undefined', () => {
    storeData['ide-yuna-credential-pin']['thread-1'] = { accountId: 42, pinnedAt: 1000 };
    expect(createPersistedCredentialPinStore().load('thread-1')).toBeUndefined();
  });

  it('pinnedAt 非数字时读取为 undefined', () => {
    storeData['ide-yuna-credential-pin']['thread-1'] = { accountId: 'acct-a', pinnedAt: 'x' };
    expect(createPersistedCredentialPinStore().load('thread-1')).toBeUndefined();
  });
});

describe('持久化钉存储禁用开关语义', () => {
  const ORIGINAL_ENV = process.env[CREDENTIAL_PIN_DISABLE_ENV];

  beforeEach(() => {
    resetPersistedState();
  });

  afterEach(() => {
    if (ORIGINAL_ENV === undefined) {
      delete process.env[CREDENTIAL_PIN_DISABLE_ENV];
    } else {
      process.env[CREDENTIAL_PIN_DISABLE_ENV] = ORIGINAL_ENV;
    }
  });

  it('禁用开关开启时 pinServedAccount 零写入', () => {
    process.env[CREDENTIAL_PIN_DISABLE_ENV] = '1';
    pinServedAccount(createPersistedCredentialPinStore(), 'thread-1', 'acct-a', 1000);
    expect(storeData['ide-yuna-credential-pin']).toEqual({});
  });

  it('开关开启（默认）时 pinServedAccount 正常写入', () => {
    pinServedAccount(createPersistedCredentialPinStore(), 'thread-1', 'acct-a', 1000);
    expect(storeData['ide-yuna-credential-pin']['thread-1']).toEqual(makeRecord('acct-a'));
  });
});
