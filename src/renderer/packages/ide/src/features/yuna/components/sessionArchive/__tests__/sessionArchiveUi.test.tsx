/** 归档 UI 小组件：水位线按钮、筛选菜单、活动文案、确认框与归档提示。 */
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import {
  SessionArchiveUiProvider,
  type SessionArchiveUiContextValue,
} from '../../../contexts/SessionArchiveUiContext';
import { SessionOverflowButton } from '../SessionOverflowButton';
import { SessionArchiveFilterMenu } from '../SessionArchiveFilterMenu';
import {
  SessionArchiveConfirmModal,
  formatArchiveActivityLine,
} from '../SessionArchiveConfirmModal';
import { SessionArchiveNotice } from '../SessionArchiveNotice';

/** 构造一个最小可用的归档上下文。 */
function makeArchiveUi(overrides: Partial<SessionArchiveUiContextValue> = {}): SessionArchiveUiContextValue {
  return {
    currentId: null,
    archivedIds: new Set(),
    attentionIds: new Set(),
    archiveFilter: 'default',
    setArchiveFilter: jest.fn(),
    searchActive: false,
    hasArchivableSessions: () => true,
    busyIds: new Set(),
    archiveAllBusy: false,
    confirmBusy: false,
    confirmRequest: null,
    confirmError: null,
    notice: null,
    archive: jest.fn(async () => undefined),
    unarchive: jest.fn(async () => true),
    archiveAll: jest.fn(async () => undefined),
    confirmArchive: jest.fn(async () => undefined),
    cancelConfirm: jest.fn(),
    dismissNotice: jest.fn(),
    undoArchive: jest.fn(async () => undefined),
    showArchivedFromNotice: jest.fn(),
    notifyArchivedNotOpenable: jest.fn(),
    ...overrides,
  };
}

describe('sessionArchive UI', () => {
  it('水位线按钮在展开/收起状态显示对应文案并回调', () => {
    const onToggle = jest.fn();
    const { rerender } = render(
      <SessionOverflowButton t={defaultT} hiddenCount={3} expanded={false} onToggle={onToggle} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '展开其余 3 个会话' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<SessionOverflowButton t={defaultT} hiddenCount={0} expanded onToggle={onToggle} />);
    expect(screen.getByRole('button', { name: '收起' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('筛选菜单展开三态并回写共享筛选状态', () => {
    const setArchiveFilter = jest.fn();
    const ui = makeArchiveUi({ setArchiveFilter });
    render(
      <SessionArchiveUiProvider value={ui}>
        <SessionArchiveFilterMenu t={defaultT} triggerClassName="test-trigger" />
      </SessionArchiveUiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '视图选项' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /仅显示已归档/ }));
    expect(setArchiveFilter).toHaveBeenCalledWith('only');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('活动文案按活动族列出数量与名称', () => {
    expect(formatArchiveActivityLine({ kind: 'turn' }, defaultT)).toBe('进行中的回合');
    expect(formatArchiveActivityLine({
      kind: 'job',
      items: [{ id: 'j1', label: '构建' }, { id: 'j2' }],
    }, defaultT)).toBe('2 个后台任务：构建、j2');
    expect(formatArchiveActivityLine({ kind: 'custom', items: [{ id: 'x' }] }, defaultT))
      .toBe('1 项其他工作（custom）');
  });

  it('归档提示可撤销或查看归档', () => {
    const onUndo = jest.fn();
    const onShowArchived = jest.fn();
    render(
      <I18nProvider>
        <SessionArchiveNotice
          notice={{ key: 1, kind: 'archived', sessionId: 's1', title: '测试' }}
          onUndo={onUndo}
          onShowArchived={onShowArchived}
          onDismiss={jest.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('会话已归档')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(onUndo).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's1' }));
    fireEvent.click(screen.getByRole('button', { name: '筛选已归档会话' }));
    expect(onShowArchived).toHaveBeenCalledTimes(1);
  });

  it('批量提示不提供撤销入口', () => {
    render(
      <I18nProvider>
        <SessionArchiveNotice
          notice={{ key: 2, kind: 'bulkArchived', count: 4 }}
          onUndo={jest.fn()}
          onShowArchived={jest.fn()}
          onDismiss={jest.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('已归档 4 个会话')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '筛选已归档会话' })).toBeInTheDocument();
  });

  it('活动确认框列清明细并在提交期间锁定按钮', () => {
    document.body.innerHTML = '<div id="root"></div>';
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    const { rerender } = render(
      <I18nProvider>
        <SessionArchiveConfirmModal
          request={{
            sessionId: 's1',
            title: '修复登录',
            activity: [{ kind: 'turn' }, { kind: 'subagent', items: [{ id: 'a1', label: '审查' }] }],
          }}
          busy={false}
          error={null}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('停止并归档此会话？')).toBeInTheDocument();
    expect(screen.getByText('进行中的回合')).toBeInTheDocument();
    expect(screen.getByText('1 个运行中的子智能体：审查')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '停止并归档' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider>
        <SessionArchiveConfirmModal
          request={{
            sessionId: 's1',
            title: '修复登录',
            activity: [{ kind: 'turn' }],
          }}
          busy
          error="写入失败"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('写入失败');
    expect(screen.getByRole('button', { name: /正在停止并归档/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
  });
});
