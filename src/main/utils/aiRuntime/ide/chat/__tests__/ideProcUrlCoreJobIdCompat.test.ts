/** proc:// 兼容当前 bg_<n> 与未来两词 slug 任务 id。 */

import {
  IdeProcUrlHandler,
  setAsyncJobControlProvider,
  type AsyncJobControlProvider,
} from '../ideProcUrlCore';
import { parseInternalUrl } from '../ideUrlParseCore';

/** 测试会话 */
const SESSION = { threadId: 't1' };

/** 构造只含任务的最小提供方 */
function makeProvider(): AsyncJobControlProvider {
  const jobs = [
    { id: 'bg_1', title: 'npm test', status: 'running', startTime: 1000 },
    { id: 'cargo-build', title: 'cargo build', status: 'completed', startTime: 2000 },
  ];
  return {
    listJobs: (ownerId) => (ownerId === 't1' ? jobs : []),
    getJob: (id, ownerId) =>
      ownerId === 't1' ? jobs.find((job) => job.id === id) : undefined,
    killJob: (id, ownerId) =>
      ownerId === 't1' && jobs.some((job) => job.id === id),
  };
}

beforeEach(() => {
  setAsyncJobControlProvider(makeProvider());
});

afterEach(() => {
  setAsyncJobControlProvider(undefined);
});

describe('proc:// 任务 id 兼容', () => {
  it('列表同时展示 bg_ 与 slug 任务', async () => {
    const handler = new IdeProcUrlHandler();
    const resource = await handler.resolve(parseInternalUrl('proc://'), {
      session: SESSION,
    });
    expect(resource.content).toContain('proc://bg_1');
    expect(resource.content).toContain('proc://cargo-build');
  });

  it('读取 slug 任务状态', async () => {
    const handler = new IdeProcUrlHandler();
    const resource = await handler.resolve(parseInternalUrl('proc://cargo-build'), {
      session: SESSION,
    });
    expect(resource.content).toContain('proc://cargo-build');
    expect(resource.content).toContain('cargo build');
  });

  it('终止 slug 任务', async () => {
    const handler = new IdeProcUrlHandler();
    const result = await handler.write(parseInternalUrl('proc://cargo-build/kill'), '', {
      session: SESSION,
    });
    expect((result.content[0] as { text: string }).text).toContain('已终止任务 cargo-build');
  });
});
