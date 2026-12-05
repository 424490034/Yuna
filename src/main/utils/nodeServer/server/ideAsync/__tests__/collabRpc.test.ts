/**
 * 协作 RPC 令牌授权：伪造 hostId/令牌越权失败，合法 host 成功。
 */
import ideCollabRpc from '../collabRpc';
import { CollabRegistry, setCollabRegistryForTests } from '../../../../aiRuntime/ide/collab/collabRegistry';
import type { CollabSessionSource } from '../../../../aiRuntime/ide/collab/sessionSource';
import type { CollabEntry } from '../../../../aiRuntime/ide/collab/types';

/** 协作 RPC 入参类型 */
type CollabRpcProps = Parameters<typeof ideCollabRpc>[0];

/** 固定会话源 */
function createSource(entries: CollabEntry[]): CollabSessionSource {
  return {
    readEntries: () => entries,
    subscribe: () => () => undefined,
  };
}

/** 调用协作 RPC */
async function callRpc(body: Record<string, unknown>) {
  return ideCollabRpc({ requestBody: { body } } as unknown as CollabRpcProps);
}

describe('ideCollabRpc token authorization', () => {
  let registry: CollabRegistry;

  beforeEach(() => {
    registry = new CollabRegistry({ source: createSource([{ id: 'e1', kind: 'message', content: 'hi' }]) });
    setCollabRegistryForTests(registry);
  });

  afterEach(() => {
    setCollabRegistryForTests(null);
    registry.dispose();
  });

  it('伪造 hostId 或令牌的结束房间请求被拒绝', async () => {
    const created = await callRpc({ action: 'create', sessionId: 'thread-1' });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.room || !created.connectionToken) {
      throw new Error('create failed');
    }
    const joined = await callRpc({ action: 'join', roomId: created.room.roomId, guestId: 'g1' });
    expect(joined.ok).toBe(true);
    if (!joined.ok || !joined.connectionToken) {
      throw new Error('join failed');
    }
    expect(joined.frames?.map(frame => frame.t)).toEqual(['welcome', 'snapshot-chunk', 'state']);

    const forged = await callRpc({
      action: 'stop',
      actorId: created.hostId,
      connectionToken: joined.connectionToken,
    });
    expect(forged.ok).toBe(false);
    expect(forged.code).toBe('forbidden');
    expect(JSON.stringify(forged)).not.toContain(joined.connectionToken);

    const unknown = await callRpc({ action: 'stop', actorId: created.hostId, connectionToken: 'forged-token' });
    expect(unknown.ok).toBe(false);
    expect(unknown.code).toBe('forbidden');

    const noToken = await callRpc({ action: 'status', actorId: created.hostId });
    expect(noToken.ok).toBe(false);
    expect(noToken.code).toBe('forbidden');

    const legal = await callRpc({ action: 'stop', connectionToken: created.connectionToken });
    expect(legal.ok).toBe(true);
    expect(registry.resolveConnection(created.connectionToken).ok).toBe(false);
  });
});

describe('ideCollabRpc guest key preload', () => {
  let registry: CollabRegistry;

  beforeEach(() => {
    registry = new CollabRegistry({ source: createSource([]) });
    setCollabRegistryForTests(registry);
  });

  afterEach(() => {
    setCollabRegistryForTests(null);
    registry.dispose();
  });

  it('无 relay 时预取直接返回就绪', async () => {
    const result = await callRpc({ action: 'preload-key', roomId: 'room_1', passphrase: 'pw' });
    expect(result.ok).toBe(true);
    expect(result.preload).toEqual({ status: 'ready', cached: false });
  });

  it('缺少房间号时预取被拒绝', async () => {
    const result = await callRpc({ action: 'preload-key' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('invalid-field');
  });

  it('取消预取返回 cancelled 且不暴露密钥', async () => {
    const result = await callRpc({ action: 'cancel-preload', roomId: 'room_1' });
    expect(result.ok).toBe(true);
    expect(result.preload).toEqual({ status: 'cancelled' });
    expect(JSON.stringify(result)).not.toContain('pw');
  });
});
