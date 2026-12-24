/** 编辑器历史下拉：水位线展开/收起、搜索态不折叠与仅归档空态。 */
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../../agent-chat/src/types/threadTypes';
import { EditorChatHistoryBody } from '../EditorChatHistoryBody';

/** 各用例可替换的归档上下文投影。 */
let mockArchiveUi: unknown;
jest.mock('../../../contexts/SessionArchiveUiContext', () => ({
  useSessionArchiveUi: () => mockArchiveUi,
}));

/** 构造历史线程。 */
function makeThreads(count: number): ThreadInfo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${index + 1}`,
    title: `会话 ${index + 1}`,
    updatedAt: index,
    previewCount: 0,
    isToday: true,
  }));
}

/** 渲染历史下拉内容，并返回每个可见行的标记。 */
function renderBody(todayThreads: ThreadInfo[], earlierThreads: ThreadInfo[] = []) {
  return render(
    <EditorChatHistoryBody
      t={defaultT}
      threadSearch=""
      onThreadSearchChange={jest.fn()}
      todayThreads={todayThreads}
      earlierThreads={earlierThreads}
      renderThreadItem={(thread) => <span key={thread.id} data-testid="history-row">{thread.title}</span>}
    />,
  );
}

describe('EditorChatHistoryBody', () => {
  beforeEach(() => {
    mockArchiveUi = {
      archiveFilter: 'default',
      setArchiveFilter: jest.fn(),
      currentId: null,
      attentionIds: new Set(),
      searchActive: false,
    };
  });

  it('默认 5 条，展开其余 3 条后显示全部，再点击收起回到 5 条', () => {
    renderBody(makeThreads(8));
    expect(screen.getAllByTestId('history-row')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: '展开其余 3 个会话' }));
    expect(screen.getAllByTestId('history-row')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: '收起' }));
    expect(screen.getAllByTestId('history-row')).toHaveLength(5);
  });

  it('搜索态展示全部命中且不出现水位线按钮', () => {
    mockArchiveUi = {
      archiveFilter: 'default',
      setArchiveFilter: jest.fn(),
      currentId: null,
      attentionIds: new Set(),
      searchActive: true,
    };
    renderBody(makeThreads(8));
    expect(screen.getAllByTestId('history-row')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /展开其余/ })).not.toBeInTheDocument();
  });

  it('仅归档无结果时给出空态并可重置筛选', () => {
    const setArchiveFilter = jest.fn();
    mockArchiveUi = {
      archiveFilter: 'only',
      setArchiveFilter,
      currentId: null,
      attentionIds: new Set(),
      searchActive: false,
    };
    renderBody([]);
    expect(screen.getByText('暂无已归档会话')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看其他会话' }));
    expect(setArchiveFilter).toHaveBeenCalledWith('default');
  });
});
