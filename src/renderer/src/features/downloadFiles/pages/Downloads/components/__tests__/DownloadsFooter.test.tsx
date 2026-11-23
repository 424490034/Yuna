import React from 'react';
import { render, screen } from '@testing-library/react';
import { setCurrentLocale } from '../../../../i18n';
import { DownloadsFooter, type DownloadsFooterProps } from '../DownloadsFooter';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/** 底部栏默认属性 */
const createProps = (
  overrides: Partial<DownloadsFooterProps> = {},
): DownloadsFooterProps => ({
  downloadSpeed: 2048,
  uploadSpeed: 1024,
  activeCount: 3,
  statsLoading: false,
  statsError: '',
  statsEmpty: false,
  selectedCount: 0,
  visibleCount: 2,
  totalBytes: 0,
  bulkBusy: false,
  batchActionItems: [],
  onBatchAction: jest.fn(),
  onPauseSelected: jest.fn(),
  onResumeSelected: jest.fn(),
  onRemoveSelected: jest.fn(),
  onDeleteFilesSelected: jest.fn(),
  ...overrides,
});

describe('DownloadsFooter 统计状态', () => {
  it('正常统计时展示速度与活跃任务数', () => {
    render(<DownloadsFooter {...createProps()} />);

    expect(screen.getByText(/↓ 2\.0 KB\/s/)).toBeInTheDocument();
    expect(screen.getByText(/↑ 1\.0 KB\/s/)).toBeInTheDocument();
    expect(screen.getByText(/活跃 3/)).toBeInTheDocument();
    expect(screen.queryByText('正在加载传输统计…')).not.toBeInTheDocument();
  });

  it('加载中时展示加载提示而非速度占位', () => {
    render(
      <DownloadsFooter
        {...createProps({ statsLoading: true, statsEmpty: true })}
      />,
    );

    expect(screen.getByText('正在加载传输统计…')).toBeInTheDocument();
    expect(screen.queryByText(/↓/)).not.toBeInTheDocument();
  });

  it('统计出错时展示错误状态并保留错误详情', () => {
    render(
      <DownloadsFooter
        {...createProps({ statsError: 'engine down', statsEmpty: true })}
      />,
    );

    expect(screen.getByText('传输统计不可用')).toBeInTheDocument();
    expect(screen.getByTitle('engine down')).toBeInTheDocument();
  });

  it('无统计数据时展示空态文案', () => {
    render(
      <DownloadsFooter
        {...createProps({ statsEmpty: true, activeCount: 0 })}
      />,
    );

    expect(screen.getByText('暂无活跃任务')).toBeInTheDocument();
    expect(screen.queryByText(/↓/)).not.toBeInTheDocument();
  });
});
