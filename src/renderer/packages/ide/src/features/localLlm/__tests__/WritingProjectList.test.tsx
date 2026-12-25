/**
 * 写作项目列表测试：删除确认框的取消/确认不得打开项目。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WritingProjectList } from '../components/writing/WritingProjectList';
import type { WritingWorkspaceController } from '../hooks/useWritingWorkspace';

// 构造最小项目控制器
function makeState() {
  return {
    state: {
      loaded: true,
      busy: false,
      list: [
        {
          id: 'p1',
          title: '项目甲',
          chapterCount: 1,
          sceneCount: 2,
          wordCount: 120,
          updatedAt: 1_700_000_000_000,
        },
      ],
      openProject: jest.fn(async () => true),
      deleteProject: jest.fn(async () => true),
      refreshList: jest.fn(async () => undefined),
      createProject: jest.fn(async () => true),
    },
  };
}

describe('WritingProjectList', () => {
  it('取消删除不会打开项目，确认删除也只移入回收站', async () => {
    const { state } = makeState();
    render(
      <WritingProjectList
        state={state as unknown as WritingWorkspaceController}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /删除项目 项目甲/ }));
    fireEvent.click(await screen.findByRole('button', { name: /取\s*消/ }));
    await waitFor(() => expect(state.openProject).not.toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /删除项目 项目甲/ }));
    fireEvent.click(await screen.findByRole('button', { name: '移入回收站' }));
    await waitFor(() => expect(state.deleteProject).toHaveBeenCalledWith('p1'));
    expect(state.openProject).not.toHaveBeenCalled();
  });
});
