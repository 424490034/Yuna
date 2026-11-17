/**
 * @jest-environment node
 */
// info ACP 暂存后台结果可见卡片测试：同 jobId 多次合并只落一条

import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';

import { clearIdeChatStore, persistDeferredAsyncResultAside, readSnapshot, writeSnapshot } from '../chatRpc';

/** 测试工作区身份键 */
const ROOT = 'folder:d:/repo/acp-deferred';

/** 播种线程（无消息，仅线程条目） */
function seedThread(threadId: string): void {
  const snapshot = readSnapshot();
  const now = Date.now();
  snapshot.threads = snapshot.threads.filter((thread) => thread.id !== threadId);
  snapshot.threads.unshift({
    id: threadId,
    title: '会话',
    createdAt: now,
    updatedAt: now,
    previewCount: 0,
    hasUserMessages: false,
    workspaceRoot: ROOT,
  });
  writeSnapshot(snapshot);
}

beforeEach(() => {
  clearIdeChatStore();
});

describe('persistDeferredAsyncResultAside', () => {
  it('同一后台结果多次合并只落一条可见卡片', () => {
    seedThread('t5');
    const message = {
      kind: 'async-result' as const,
      text: '后台结果正文',
      jobs: [
        {
          jobId: 'job-1',
          type: 'bash' as const,
          status: 'completed' as const,
          startTime: 1,
          label: 'sleep 1',
        },
      ],
    };
    persistDeferredAsyncResultAside('t5', message as never);
    persistDeferredAsyncResultAside('t5', message as never);
    const history = readSnapshot().messages['t5'] ?? [];
    const cards = history.filter((item) => item.meta?.asyncJob?.jobId === 'job-1');
    expect(cards).toHaveLength(1);
  });
});
