import React, { useCallback } from 'react';
import type { MenuProps } from 'antd';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_COLUMNS } from '../../utils';
import { DownloadsToolbar } from '../DownloadsToolbar';
import type { DownloaderDropdownProps } from '../../../../components/ui/Menu';
import type { CompletionShutdownState } from '../StatusBar/types';

/** 关机状态桩（延迟到渲染时读取，避免 mock 工厂提前求值） */
const shutdownMock = {
  toggle: jest.fn<Promise<string | null>, []>(async () => null),
  value: {
    state: null as CompletionShutdownState | null,
    pending: false,
    active: false,
    available: true,
    description: '全部下载完成后自动关机',
    toggle: jest.fn<Promise<string | null>, []>(async () => null),
  },
};

/** 消息桩 */
const messageMock = {
  success: jest.fn(),
  error: jest.fn(),
  warning: jest.fn(),
  info: jest.fn(),
};

jest.mock('../StatusBar/useCompletionShutdown', () => ({
  useCompletionShutdown: () => shutdownMock.value,
}));

jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => messageMock,
}));

/** 菜单项类型 */
type MockMenuItem = NonNullable<MenuProps['items']>[number];

/**
 * 渲染替身菜单项
 * @param items 菜单项
 * @param onSelect 菜单选择回调
 * @returns 菜单项节点
 */
const renderMockMenuItems = (
  items: MenuProps['items'],
  onSelect: (key: string) => void,
): React.ReactNode[] =>
  (items ?? []).map((item: MockMenuItem, index: number) => {
    if (!item) {
      return null;
    }
    if (item.type === 'divider') {
      return <li key={`divider-${index}`} role="separator" />;
    }
    if (item.type === 'group') {
      return (
        <li key={`group-${index}`}>
          {renderMockMenuItems(item.children, onSelect)}
        </li>
      );
    }
    if (item.type === 'submenu') {
      return (
        <li key={String(item.key)} role="menuitem" aria-disabled={item.disabled ? 'true' : undefined}>
          <span>{item.label}</span>
          <ul>{renderMockMenuItems(item.children, onSelect)}</ul>
        </li>
      );
    }
    return (
      <li
        key={String(item.key)}
        role="menuitem"
        aria-disabled={item.disabled ? 'true' : undefined}
        onClick={item.disabled ? undefined : () => onSelect(String(item.key))}
      >
        <span>{item.label}</span>
      </li>
    );
  });

/**
 * 下拉菜单替身
 * 保留展开、禁用与选择语义，但不渲染 antd Dropdown，
 * 避免 @rc-component/overflow 创建无法释放的 MessageChannel 消息端口
 * @param props 下拉属性
 * @returns 下拉元素
 */
const MockDownloaderDropdown: React.FC<DownloaderDropdownProps> = ({
  trigger,
  items,
  onSelect,
  disabled = false,
}: DownloaderDropdownProps) => {
  const [open, setOpen] = React.useState(false);

  /** 切换展开状态 */
  const handleTriggerClick = useCallback(() => {
    if (!disabled) {
      setOpen((prev) => !prev);
    }
  }, [disabled]);

  /** 处理菜单选择 */
  const handleSelect = useCallback(
    (key: string) => {
      setOpen(false);
      onSelect?.(key);
    },
    [onSelect],
  );

  return (
    <div>
      <div onClick={handleTriggerClick}>{trigger}</div>
      {open ? (
        <ul role="menu">{renderMockMenuItems(items, handleSelect)}</ul>
      ) : null}
    </div>
  );
};

jest.mock('../../../../components/ui/Menu', () => ({
  ...jest.requireActual('../../../../components/ui/Menu'),
  DownloaderDropdown: (props: DownloaderDropdownProps) =>
    MockDownloaderDropdown(props),
}));

/** 关机状态构造 */
const offState: CompletionShutdownState = {
  supported: true,
  phase: 'off',
  deadline: null,
  error: null,
  message: null,
};

/**
 * 重置光标关机的桩状态
 * @param patch 状态补丁
 */
const setShutdownState = (
  patch: Partial<typeof shutdownMock.value>,
): void => {
  shutdownMock.value = {
    state: offState,
    pending: false,
    active: false,
    available: true,
    description: '全部下载完成后自动关机',
    toggle: shutdownMock.toggle,
    ...patch,
  };
};

/**
 * 渲染工具栏
 * @returns 渲染结果
 */
const renderToolbar = () =>
  render(
    <DownloadsToolbar
      search=""
      onChangeSearch={jest.fn()}
      typeFilters={[]}
      typeCounts={{ all: 0, http: 0, ftp: 0, bt: 0, magnet: 0, metalink: 0 }}
      onToggleType={jest.fn()}
      onClearTypes={jest.fn()}
      onPauseAll={jest.fn()}
      onResumeAll={jest.fn()}
      onPurge={jest.fn()}
      columns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
      onToggleColumn={jest.fn()}
      onResetColumns={jest.fn()}
      sortColumn="createdAt"
      onSort={jest.fn()}
      onResetSort={jest.fn()}
      inspectorEnabled
      inspectorVisible={false}
      onToggleInspector={jest.fn()}
    />,
  );

describe('DownloadsToolbar 完成后关机菜单', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('启用完成后关机并请求后端开关', async () => {
    setShutdownState({});
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByText('完成后关机'));
    expect(shutdownMock.toggle).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));

    expect(shutdownMock.toggle).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(messageMock.success).toHaveBeenCalledWith('已启用完成后关机'),
    );
  });

  it('激活时展示取消文案并支持取消倒计时', async () => {
    setShutdownState({
      active: true,
      state: {
        ...offState,
        phase: 'countdown',
        deadline: Date.now() + 30_000,
      },
      description: '将在 30 秒后关机，可随时取消',
    });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(
      await screen.findByText('将在 30 秒后关机，可随时取消'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('取消完成后关机'));

    expect(shutdownMock.toggle).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(messageMock.success).toHaveBeenCalledWith('已取消完成后关机'),
    );
  });

  it('失败时弹出错误原因', async () => {
    shutdownMock.toggle.mockResolvedValueOnce('关机失败：permission denied');
    setShutdownState({});
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByText('完成后关机'));
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));

    await waitFor(() =>
      expect(messageMock.error).toHaveBeenCalledWith(
        '关机失败：permission denied',
      ),
    );
  });

  it('平台不支持时禁用开关并展示原因', async () => {
    setShutdownState({
      available: false,
      state: { ...offState, supported: false },
      description: '当前系统不支持自动关机',
    });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    const item = await screen.findByText('完成后关机');
    expect(item.closest('li')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('当前系统不支持自动关机')).toBeInTheDocument();
  });
});
