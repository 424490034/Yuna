/**
 * 云端模型共享逻辑测试：IDE 复合键、勾选过滤与失效状态。
 */
import {
  decodeIdeCloudModelKey,
  encodeIdeCloudModelKey,
  IDE_CLOUD_MODEL_PREFIX,
  isCloudModelId,
  selectIdeCloudModels,
} from '../cloud';

describe('IDE 云端模型引用', () => {
  it('编码后能还原提供商与模型条目', () => {
    const key = encodeIdeCloudModelKey({ providerId: 'prov/a', entryId: 'entry b' });

    expect(key).toBe(`${IDE_CLOUD_MODEL_PREFIX}prov%2Fa/entry%20b`);
    expect(decodeIdeCloudModelKey(key)).toEqual({ providerId: 'prov/a', entryId: 'entry b' });
    expect(isCloudModelId(key)).toBe(true);
  });

  it('拒绝旧 OpenRouter 引用与结构不完整的引用', () => {
    expect(isCloudModelId('openrouter/a/b')).toBe(false);
    expect(decodeIdeCloudModelKey('ide-cloud/a')).toBeNull();
    expect(decodeIdeCloudModelKey('ide-cloud/a/b/c')).toBeNull();
    expect(decodeIdeCloudModelKey('ide-cloud/%20/b')).toBeNull();
    expect(decodeIdeCloudModelKey('ide-cloud/a/%E0%A4%A')).toBeNull();
  });
});

describe('IDE 云端模型勾选', () => {
  it('只保留可用且仍存在的勾选项，并保持模型顺序', () => {
    const selected = selectIdeCloudModels(
      [
        { key: 'k2', available: true },
        { key: 'k1', available: false },
        { key: 'k3', available: true },
      ],
      ['k3', 'missing', 'k2', 'k3', 'k1'],
    );

    expect(selected).toEqual(['k2', 'k3']);
  });
});
