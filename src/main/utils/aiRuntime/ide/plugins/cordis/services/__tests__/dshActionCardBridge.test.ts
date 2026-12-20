/** DSH Host actionCards 与 Remote 参数水合回归。 */
const getRootCtx = jest.fn();
const getDshAgentFacade = jest.fn();

jest.mock('../../cordisRuntime', () => ({ getRootCtx }));
jest.mock('../dshSessionCompat', () => ({ getDshAgentFacade }));

import {
  actDshActionCardThroughOfficialService,
  hydrateDshRemoteCallArgs,
} from '../dshActionCardBridge';

describe('dshActionCardBridge', () => {
  beforeEach(() => {
    getRootCtx.mockReset();
    getDshAgentFacade.mockReset();
  });

  it('优先调用官方 actionCards.act 并传 IDE agent 门面', async () => {
    const facade = { id: 'thread-1' };
    const act = jest.fn().mockResolvedValue({ status: 'settled', decision: { cardId: 'card', action: 'x', phase: 'done' } });
    getRootCtx.mockReturnValue({ get: (name: string) => name === 'actionCards' ? { act } : undefined });
    getDshAgentFacade.mockReturnValue(facade);
    await expect(actDshActionCardThroughOfficialService({
      threadId: 'thread-1', cardId: 'card', verb: 'run', payload: { x: 1 },
    })).resolves.toEqual({ status: 'settled', decision: { cardId: 'card', action: 'x', phase: 'done' } });
    expect(act).toHaveBeenCalledWith(facade, 'card', 'run', { x: 1 });
  });

  it('官方服务缺失时返回 undefined，由现有事件日志兜底', async () => {
    getRootCtx.mockReturnValue(undefined);
    await expect(actDshActionCardThroughOfficialService({ threadId: 't', cardId: 'c', verb: 'dismiss' }))
      .resolves.toBeUndefined();
  });

  it('workspaceFiles 的 SessionId 在水合时解析为 WorkspaceFileScope', async () => {
    const signal = new AbortController().signal;
    const scopeOf = jest.fn().mockResolvedValue({ sessionId: 'thread-1', workspaceRoot: 'C:/ws' });
    await expect(hydrateDshRemoteCallArgs('workspaceFiles', 'stat', ['thread-1', 'a.txt', signal], { scopeOf }))
      .resolves.toEqual([{ sessionId: 'thread-1', workspaceRoot: 'C:/ws' }, 'a.txt', signal]);
    expect(scopeOf).toHaveBeenCalledWith('thread-1', signal);
  });
});
