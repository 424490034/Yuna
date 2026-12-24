/** 归档集 Hook：只投影 DSH 工作区快照，并在快照变化时更新。 */
import { act, renderHook } from '@testing-library/react';

type Listener = () => void;
let snapshot = { archivedSessionIds: ['s1'] };
const listeners = new Set<Listener>();
const list = {
  getSnapshot: () => snapshot,
  subscribe: (listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

jest.mock('../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter', () => ({
  getDshWorkspacesHostService: () => ({ list }),
}));

import { useDshArchivedSessionIds } from '../useSessionArchiveState';

describe('useDshArchivedSessionIds', () => {
  it('订阅工作区快照并投影最新归档集合', () => {
    const { result } = renderHook(() => useDshArchivedSessionIds());
    expect([...result.current]).toEqual(['s1']);
    act(() => {
      snapshot = { archivedSessionIds: ['s1', 's2'] };
      listeners.forEach((listener) => listener());
    });
    expect([...result.current]).toEqual(['s1', 's2']);
  });
});
