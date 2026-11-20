import React from 'react';
import { render, screen } from '@testing-library/react';
import { setCurrentLocale } from '../../../../../i18n';
import type { DownloadTaskView } from '../../../types';
import { Inspector } from '../index';

/** 任务详情 hook mock */
const mockUseTaskDetail = jest.fn();

jest.mock('../../../hooks/useTaskDetail', () => ({
  useTaskDetail: () => mockUseTaskDetail(),
}));

jest.mock('../../../../../../../apis/aria2/downloader', () => ({
  useQueryActivity: () => [{ data: { events: [] } }],
}));

jest.mock('../../../../../../../providers/windowWrapperConfig', () => ({
  useWindowWrapperConfigContext: () => ({ contentHeight: 800 }),
}));

jest.mock('../OverviewTab', () => ({
  OverviewTab: () => <div>overview-tab</div>,
}));

jest.mock('../FilesTab', () => ({
  FilesTab: () => <div>files-tab</div>,
}));

jest.mock('../PiecesTab', () => ({
  PiecesTab: () => <div>pieces-tab</div>,
}));

jest.mock('../PeersTab', () => ({
  PeersTab: () => <div>peers-tab</div>,
}));

jest.mock('../TrackersTab', () => ({
  TrackersTab: () => <div>trackers-tab</div>,
}));

jest.mock('../ActivityTab', () => ({
  ActivityTab: () => <div>activity-tab</div>,
}));

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/** 任务视图 */
const createTask = (): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo',
  type: 'http',
  status: 'complete',
  tone: 'completed',
  statusText: '已完成',
  totalBytes: 1000,
  completedBytes: 1000,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: 0,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
});

/** 详情返回默认值 */
const createDetail = (overrides: Record<string, unknown> = {}) => ({
  status: undefined,
  files: [],
  peers: [],
  options: undefined,
  loading: false,
  error: '',
  empty: false,
  refresh: jest.fn(),
  ...overrides,
});

/** 渲染检查器 */
const renderInspector = () =>
  render(
    <Inspector
      task={createTask()}
      visible
      onClose={jest.fn()}
      onAction={jest.fn()}
    />,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockUseTaskDetail.mockReturnValue(createDetail());
});

describe('Inspector 详情状态', () => {
  it('加载中时渲染加载提示', () => {
    mockUseTaskDetail.mockReturnValue(createDetail({ loading: true }));

    renderInspector();

    expect(screen.getByText('正在加载任务详情…')).toBeInTheDocument();
  });

  it('加载失败时渲染错误横幅', () => {
    mockUseTaskDetail.mockReturnValue(
      createDetail({ error: 'engine down', empty: true }),
    );

    renderInspector();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('读取任务失败');
    expect(alert).toHaveTextContent('engine down');
  });

  it('无详情数据时渲染空态文案', () => {
    mockUseTaskDetail.mockReturnValue(createDetail({ empty: true }));

    renderInspector();

    expect(screen.getByText('任务详情不可用')).toBeInTheDocument();
  });

  it('详情正常时不渲染任何状态提示', () => {
    renderInspector();

    expect(
      screen.queryByText('正在加载任务详情…'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('任务详情不可用')).not.toBeInTheDocument();
  });
});

describe('Inspector 间距布局', () => {
  it('头部、主体与操作栏使用舒适的内边距和间距', () => {
    renderInspector();

    expect(screen.getByTestId('inspector-head')).toHaveStyle({
      gap: '16px',
      padding: '10px 20px 12px',
    });
    expect(screen.getByTestId('inspector-body')).toHaveStyle({
      gap: '16px',
      padding: '0 20px 20px',
    });
    expect(screen.getByTestId('inspector-action-bar')).toHaveStyle({
      gap: '8px',
      padding: '12px 20px',
    });
  });
});
