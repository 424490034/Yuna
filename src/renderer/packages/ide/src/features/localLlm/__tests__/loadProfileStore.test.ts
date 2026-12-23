/**
 * 启动参数档位存储测试。
 */
import {
  MAX_LOAD_PROFILES,
  deleteLoadProfile,
  readLoadProfiles,
  saveLoadProfile,
  type KeyValueStorage,
} from '../utils/loadProfileStore';

// 内存存储桩
function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('loadProfileStore', () => {
  it('保存、同名覆盖与读取隔离模型', () => {
    const storage = memoryStorage();
    saveLoadProfile('m1', '长文', { contextSize: 8192 }, storage, 1000);
    saveLoadProfile('m2', '极速', { contextSize: 2048 }, storage, 1100);
    expect(readLoadProfiles('m1', storage).length).toBe(1);
    expect(readLoadProfiles('m2', storage)[0].name).toBe('极速');

    saveLoadProfile('m1', '长文', { contextSize: 16384 }, storage, 2000);
    const m1 = readLoadProfiles('m1', storage);
    expect(m1.length).toBe(1);
    expect(m1[0].values.contextSize).toBe(16384);
    expect(m1[0].updatedAt).toBe(2000);
  });

  it('拒绝空名称并限制数量上限', () => {
    const storage = memoryStorage();
    expect(() => saveLoadProfile('m1', '   ', {}, storage)).toThrow('profile_name_empty');
    for (let i = 0; i < MAX_LOAD_PROFILES; i += 1) {
      saveLoadProfile('m1', `档位${i}`, { contextSize: 2048 + i }, storage, i);
    }
    expect(() => saveLoadProfile('m1', '超上限', {}, storage)).toThrow('profile_limit_exceeded');
    // 已存在的名称仍可覆盖更新
    expect(() => saveLoadProfile('m1', '档位0', { contextSize: 9999 }, storage)).not.toThrow();
  });

  it('删除与损坏数据容错', () => {
    const storage = memoryStorage();
    saveLoadProfile('m1', 'A', { threads: 4 }, storage);
    const saved = readLoadProfiles('m1', storage)[0];
    deleteLoadProfile('m1', saved.id, storage);
    expect(readLoadProfiles('m1', storage)).toEqual([]);
    storage.setItem('local-llm-load-profiles-v1', '{bad json');
    expect(readLoadProfiles('m1', storage)).toEqual([]);
  });
});
