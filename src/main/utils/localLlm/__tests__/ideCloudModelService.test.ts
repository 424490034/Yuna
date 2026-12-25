/**
 * IDE 云端模型服务测试：可用性过滤、勾选持久化与防串提供商解析。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildIdeCloudState,
  IdeCloudModelService,
  normalizeIdeCloudSelection,
} from '../ideCloudModelService';
import type { IdeCloudModelSettings } from '../ideCloudModelService';
import { encodeIdeCloudModelKey } from '../../../../shared/localLlm/cloud';

// 测试用 IDE 模型设置
const SETTINGS: IdeCloudModelSettings = {
  providers: [{ id: 'p1', displayName: '提供商一', paradigm: 'openai-compatible' }],
  entries: [
    { id: 'e1', providerId: 'p1', displayName: '模型甲', requestName: 'model-a' },
    { id: 'e2', providerId: 'p1', displayName: '未启用模型', requestName: 'model-b' },
    { id: 'e3', providerId: 'missing', displayName: '缺少提供商', requestName: 'model-c' },
  ],
  enabledIds: ['e1', 'e3'],
};

describe('buildIdeCloudState', () => {
  it('仅已启用且解析成功的模型可用，并保留失效勾选', () => {
    const key1 = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
    const key2 = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e2' });
    const key3 = encodeIdeCloudModelKey({ providerId: 'missing', entryId: 'e3' });
    const state = buildIdeCloudState({
      settings: SETTINGS,
      selected: [key1, key2, key3],
      resolve: (ref) =>
        ref.providerId === 'p1' && ref.entryId === 'e1'
          ? { ok: true }
          : { ok: false, error: '缺少提供商配置' },
      now: 100,
    });

    expect(state.enabledCount).toBe(2);
    expect(state.availableCount).toBe(1);
    expect(state.selectedCount).toBe(1);
    expect(state.providers.map((provider) => provider.id)).toEqual(['p1', 'missing']);
    const options = state.providers.flatMap((provider) => provider.models);
    expect(options.find((option) => option.entryId === 'e1')).toMatchObject({
      selected: true,
      available: true,
      reason: null,
    });
    expect(options.find((option) => option.entryId === 'e2')).toMatchObject({
      selected: true,
      available: false,
    });
    expect(options.find((option) => option.entryId === 'e2')?.reason).toContain('IDE');
    expect(options.find((option) => option.entryId === 'e3')).toMatchObject({
      selected: true,
      available: false,
      reason: '缺少提供商配置',
    });
  });
});

describe('IdeCloudModelService', () => {
  it('选择写入后可重读，非法与旧 OpenRouter 引用被剔除', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-cloud-models-'));
    try {
      const key = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
      const create = (): IdeCloudModelService =>
        new IdeCloudModelService({
          dir,
          readSettings: () => SETTINGS,
          resolve: () => ({ ok: true }),
          now: () => 100,
        });
      const saved = await create().setSelected([key, key, 'openrouter/a/b', 'bad']);
      expect(saved.selectedCount).toBe(1);
      expect((await create().getState()).providers[0].models[0].selected).toBe(true);
      const raw = JSON.parse(await fs.readFile(path.join(dir, 'ide-cloud-models.json'), 'utf8')) as {
        selected: string[];
      };
      expect(raw.selected).toEqual([key]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('普通化勾选值只保留合法的 IDE 复合引用', () => {
    const key = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
    expect(normalizeIdeCloudSelection([key, 'openrouter/a/b', 42, key])).toEqual([key]);
    expect(normalizeIdeCloudSelection('not-an-array')).toEqual([]);
  });
});
