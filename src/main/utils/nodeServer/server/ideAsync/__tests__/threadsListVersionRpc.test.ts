// info 线程列表版本增量 RPC：同版本不回行、版本变化只回变化行、全量校准与删除收敛
import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore } from '../chatRpc';

/** chatRpc 入参形状 */
type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 请求 */
function makeChatProps(action: string, args: unknown[], winId = 'win-main'): ChatProps {
  return {
    requestBody: { body: { action, args, yunaWinId: winId } },
  } as unknown as ChatProps;
}

/** 轻量列表响应形状 */
type LightResult = {
  threads: Array<{ id: string; title: string; updatedAt: number }>;
  listVersion: string;
  versions: Record<string, string>;
  incremental?: boolean;
  order?: string[];
  removedIds?: string[];
};

/** 详情响应形状 */
type DetailResult = {
  threads: Array<{ id: string; title: string }>;
  versions: Record<string, string>;
};

/** 版本映射转提示（渲染层增量请求口径） */
function toHints(versions: Record<string, string>): Array<{ id: string; version: string }> {
  return Object.entries(versions).map(([id, version]) => ({ id, version }));
}

const ROOT = 'D:/yuna-ai/thread-version';

describe('线程列表版本增量 RPC', () => {
  beforeEach(() => {
    clearIdeChatStore();
  });

  it('同版本增量请求返回空变化行与完整顺序', async () => {
    const first = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };
    const second = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };

    const full = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;
    expect(full.threads.map((row) => row.id)).toEqual([second.id, first.id]);
    expect(Object.keys(full.versions).sort()).toEqual([first.id, second.id].sort());
    expect(typeof full.listVersion).toBe('string');

    const incremental = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT, toHints(full.versions)]),
    )) as unknown as LightResult;
    expect(incremental.incremental).toBe(true);
    expect(incremental.threads).toEqual([]);
    expect(incremental.order).toEqual([second.id, first.id]);
    expect(incremental.removedIds).toEqual([]);
    expect(incremental.listVersion).toBe(full.listVersion);
    expect(incremental.versions).toEqual({});

    const details = (await chatRpc(
      makeChatProps('threads:listDetailsScoped', [ROOT, []]),
    )) as unknown as DetailResult;
    expect(details.threads.map((row) => row.id)).toEqual([second.id, first.id]);

    const detailIncremental = (await chatRpc(
      makeChatProps('threads:listDetailsScoped', [ROOT, toHints(details.versions)]),
    )) as unknown as DetailResult;
    expect(detailIncremental.threads).toEqual([]);
  });

  it('版本变化只回变化行且快照版本随之变化', async () => {
    const created = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };
    await chatRpc(makeChatProps('threads:createScoped', [ROOT]));

    const full = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;
    const previousVersions = { ...full.versions };

    await chatRpc(makeChatProps('threads:rename', [created.id, '版本变化标题']));
    const incremental = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT, toHints(previousVersions)]),
    )) as unknown as LightResult;

    expect(incremental.threads).toHaveLength(1);
    expect(incremental.threads[0]).toMatchObject({ id: created.id, title: '版本变化标题' });
    expect(incremental.listVersion).not.toBe(full.listVersion);
    expect(incremental.versions[created.id]).toBeDefined();
    expect(incremental.versions[created.id]).not.toBe(previousVersions[created.id]);

    const detailIncremental = (await chatRpc(
      makeChatProps('threads:listDetailsScoped', [ROOT, toHints(previousVersions)]),
    )) as unknown as DetailResult;
    expect(detailIncremental.threads).toHaveLength(1);
    expect(detailIncremental.threads[0]).toMatchObject({ id: created.id, title: '版本变化标题' });
  });

  it('全量校准（无版本提示）始终返回完整列表', async () => {
    await chatRpc(makeChatProps('threads:createScoped', [ROOT]));
    await chatRpc(makeChatProps('threads:createScoped', [ROOT]));
    const full = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;
    const recalibrated = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;
    expect(recalibrated.threads).toHaveLength(2);
    expect(recalibrated.incremental).toBeUndefined();
    expect(recalibrated.listVersion).toBe(full.listVersion);
  });

  it('线程删除时增量响应回传 removedIds 并从顺序中剔除', async () => {
    const keep = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };
    const removed = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };
    const full = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;

    await chatRpc(makeChatProps('threads:delete', [removed.id], 'win-main'));
    const incremental = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT, toHints(full.versions)]),
    )) as unknown as LightResult;

    expect(incremental.removedIds).toContain(removed.id);
    expect(incremental.order).toEqual([keep.id]);
    expect(incremental.threads).toEqual([]);
    expect(incremental.listVersion).not.toBe(full.listVersion);
  });

  it('旧调用方的 updatedAt 提示仍可跳过未变化线程', async () => {
    const created = (await chatRpc(
      makeChatProps('threads:createScoped', [ROOT]),
    )) as unknown as { id: string };
    const full = (await chatRpc(
      makeChatProps('threads:listLightScoped', [ROOT]),
    )) as unknown as LightResult;

    const legacy = (await chatRpc(
      makeChatProps('threads:listDetailsScoped', [
        ROOT,
        full.threads.map((row) => ({ id: row.id, updatedAt: row.updatedAt })),
      ]),
    )) as unknown as DetailResult;
    expect(legacy.threads).toEqual([]);
    expect(created.id).toBeTruthy();
  });
});
