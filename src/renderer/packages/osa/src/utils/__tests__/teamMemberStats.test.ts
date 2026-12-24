import { memberCompletionRate } from '../teamMemberStats'

describe('memberCompletionRate', () => {
  it('按已完成 / 全部任务算整数百分比', () => {
    expect(memberCompletionRate({ id: '2', name: 'member-1', completed: 3, inProgress: 1, pending: 0 })).toBe(75)
    expect(memberCompletionRate({ id: '2', name: 'member-1', completed: 2, inProgress: 0, pending: 1 })).toBe(67)
  });

  it('没有任务时为 0，未开始任务时为 0', () => {
    expect(memberCompletionRate({ id: '2', name: 'member-1', completed: 0, inProgress: 0, pending: 0 })).toBe(0)
    expect(memberCompletionRate({ id: '2', name: 'member-1', completed: 0, inProgress: 0, pending: 4 })).toBe(0)
  });

  it('全部完成时为 100', () => {
    expect(memberCompletionRate({ id: '2', name: 'member-1', completed: 5, inProgress: 0, pending: 0 })).toBe(100)
  });
});
