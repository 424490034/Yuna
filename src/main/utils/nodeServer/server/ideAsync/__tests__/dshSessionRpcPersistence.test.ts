/** 线程重命名与删除写入真实 DSH 标题事件的 RPC 集成。 */
import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

jest.mock('../workspaceRpc', () => ({
  readIdeWorkspaceRoot: jest.fn(() => null),
  readIdeWorkspaceIdentity: jest.fn(() => null),
  registerIdentityMigrationSink: jest.fn(),
}));

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';
import { normalizeDshSessionTitle } from '../../../../../../shared/ide/dshSessionTitle';

type ChatProps = Parameters<typeof chatRpc>[0];
interface SnapshotView {
  threads: Array<{ id: string; title: string }>;
  dshSessionEvents?: Record<string, Array<Record<string, unknown>>>;
  dshSessionEventIssues?: Record<string, unknown>;
}

function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'dsh-log-test' } } } as unknown as ChatProps;
}

describe('线程 RPC 的 DSH 持久日志', () => {
  beforeEach(() => clearIdeChatStore());

  it('重命名归一化标题并追加真实序号，返回投影字段', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    const rawTitle = '  \u001b[31m标题\u001b[0m  ' + 'x'.repeat(100);
    const result = await chatRpc(makeChatProps('threads:rename', [
      created.id,
      rawTitle,
    ])) as { ok: boolean; title: string; seq: number };
    const expected = normalizeDshSessionTitle(rawTitle);

    expect(result).toEqual({ ok: true, title: expected, seq: 0 });
    const snapshot = readSnapshot() as unknown as SnapshotView;
    expect(snapshot.dshSessionEvents?.[created.id]).toEqual([
      expect.objectContaining({
        type: 'session/title', seq: 0,
        data: { title: expected, messageSeqs: [], source: { kind: 'user' } },
      }),
    ]);
  });

  it('损坏日志拒绝覆盖且不修改线程标题', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    const snapshot = readSnapshot() as unknown as SnapshotView;
    snapshot.dshSessionEventIssues = { [created.id]: { error: 'broken', raw: [] } };
    writeSnapshot(snapshot as never);

    const result = await chatRpc(makeChatProps('threads:rename', [created.id, '不应写入']));
    expect(result).toEqual({ ok: false, error: 'dsh-session-log-invalid' });
    expect((readSnapshot() as unknown as SnapshotView).threads.find(item => item.id === created.id)?.title)
      .not.toBe('不应写入');
  });

  it('删除线程同步清除日志和隔离记录', async () => {
    const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
    await chatRpc(makeChatProps('threads:rename', [created.id, '待删除']));
    const snapshot = readSnapshot() as unknown as SnapshotView;
    snapshot.dshSessionEventIssues = { [created.id]: { error: 'broken', raw: [] } };
    writeSnapshot(snapshot as never);

    expect(await chatRpc(makeChatProps('threads:delete', [created.id]))).toEqual({ ok: true });
    const after = readSnapshot() as unknown as SnapshotView;
    expect(after.dshSessionEvents?.[created.id]).toBeUndefined();
    expect(after.dshSessionEventIssues?.[created.id]).toBeUndefined();
  });
});
