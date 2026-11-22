import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../../i18n';
import type { MediaDownloadTask } from '../../../../../../apis/aria2/media';
import { MediaTaskPanel } from '../MediaTaskPanel';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/** 创建媒体任务 */
const createTask = (
  overrides: Partial<MediaDownloadTask> = {},
): MediaDownloadTask => ({
  id: 'media-1',
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: 'C:/downloads/video.mp4',
  filename: 'video.mp4',
  status: 'downloading',
  downloadedBytes: 2048,
  speed: '1.5x',
  progress: '60000000',
  progressPercent: 40,
  durationMs: 60000,
  processedMs: 24000,
  error: '',
  sourcePage: 'https://example.com/watch',
  createdAt: 1,
  finishedAt: 0,
  ...overrides,
});

describe('MediaTaskPanel', () => {
  it('无任务时不渲染空卡片', () => {
    const { container } = render(
      <MediaTaskPanel tasks={[]} pendingIds={[]} onCancel={jest.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('空态展示新建媒体任务入口', () => {
    const onCreateTask = jest.fn();
    render(
      <MediaTaskPanel
        tasks={[]}
        pendingIds={[]}
        onCancel={jest.fn()}
        onCreateTask={onCreateTask}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('New media task') }));
    expect(onCreateTask).toHaveBeenCalledTimes(1);
  });

  it('展示文件名、状态、进度、速度与取消按钮', () => {
    const onCancel = jest.fn();
    render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText('媒体下载')).toBeInTheDocument();
    expect(screen.getByText('video.mp4')).toBeInTheDocument();
    expect(screen.getByText('HLS')).toBeInTheDocument();
    expect(screen.getByText('下载中')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.getByText(/1\.5x/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onCancel).toHaveBeenCalledWith('media-1');
  });

  it('完成与失败任务展示输出文件或错误且不可取消', () => {
    render(
      <MediaTaskPanel
        tasks={[
          createTask({ id: 'done', status: 'completed', progressPercent: 100 }),
          createTask({
            id: 'failed',
            filename: 'broken.mp4',
            status: 'failed',
            error: 'FFmpeg 退出码 1',
          }),
        ]}
        pendingIds={[]}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByText('已完成')).toBeInTheDocument();
    expect(screen.getByText(/输出文件/)).toBeInTheDocument();
    expect(screen.getByText('已失败')).toBeInTheDocument();
    expect(screen.getByText('FFmpeg 退出码 1')).toBeInTheDocument();
    expect(screen.queryByText('取消')).not.toBeInTheDocument();
  });

  it('下载中显示暂停，暂停后显示恢复', () => {
    const onPause = jest.fn();
    const onResume = jest.fn();
    const { rerender } = render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={jest.fn()}
        onPause={onPause}
        onResume={onResume}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Pause') }));
    expect(onPause).toHaveBeenCalledWith('media-1');

    rerender(
      <MediaTaskPanel
        tasks={[createTask({ status: 'paused' })]}
        pendingIds={[]}
        onCancel={jest.fn()}
        onPause={onPause}
        onResume={onResume}
      />,
    );
    expect(screen.getByText(t('Paused'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('Resume') }));
    expect(onResume).toHaveBeenCalledWith('media-1');
  });

  it('取消中的任务显示 loading', () => {
    render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={['media-1']}
        onCancel={jest.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: t('Cancel') });
    expect(button).toBeDisabled();
  });

  it('清理已完成记录前需要二次确认', () => {
    const onClear = jest.fn();
    render(
      <MediaTaskPanel
        tasks={[createTask({ status: 'completed', progressPercent: 100 })]}
        pendingIds={[]}
        onCancel={jest.fn()}
        onClear={onClear}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('Clear completed records') }),
    );
    expect(onClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('取消确认后保持弹窗与 loading，外部请求结束才关闭', async () => {
    const onCancel = jest.fn();
    const { rerender } = render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /确\s*定/ })).toHaveClass(
      'ant-btn-loading',
    );

    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={['media-1']}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByRole('button', { name: /确\s*定/ })).toHaveClass(
      'ant-btn-loading',
    );

    rerender(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('清理确认后保持 loading，外部清理结束才关闭', async () => {
    const onClear = jest.fn();
    const completedTask = createTask({
      status: 'completed',
      progressPercent: 100,
    });
    const { rerender } = render(
      <MediaTaskPanel
        tasks={[completedTask]}
        pendingIds={[]}
        onCancel={jest.fn()}
        onClear={onClear}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('Clear completed records') }),
    );
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onClear).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(onClear).toHaveBeenCalledTimes(1);

    rerender(
      <MediaTaskPanel
        tasks={[completedTask]}
        pendingIds={[]}
        onCancel={jest.fn()}
        clearing
        onClear={onClear}
      />,
    );
    expect(screen.getByRole('button', { name: /确\s*定/ })).toHaveClass(
      'ant-btn-loading',
    );

    rerender(
      <MediaTaskPanel
        tasks={[completedTask]}
        pendingIds={[]}
        onCancel={jest.fn()}
        clearing={false}
        onClear={onClear}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('异步回调在 Promise 结束前保持 loading', async () => {
    let resolveCancel: (() => void) | undefined;
    const onCancel = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCancel = resolve;
        }),
    );
    render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(screen.getByRole('button', { name: /确\s*定/ })).toHaveClass(
      'ant-btn-loading',
    );

    resolveCancel?.();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('异步取消失败时保留确认框', async () => {
    const onCancel = jest.fn(() => Promise.reject(new Error('取消失败')));
    render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /确\s*定/ })).not.toHaveClass(
        'ant-btn-loading',
      );
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('异步取消返回失败时保留确认框并展示错误', async () => {
    const onCancel = jest.fn(() => Promise.resolve(false));
    render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        error="网络异常"
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(
      screen.getByText(new RegExp(t('Failed to cancel media download'))),
    ).toBeInTheDocument();
  });

  it('取消失败后关闭确认框并展示错误', async () => {
    const onCancel = jest.fn();
    const { rerender } = render(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('Cancel') }));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    rerender(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={['media-1']}
        onCancel={onCancel}
      />,
    );
    rerender(
      <MediaTaskPanel
        tasks={[createTask()]}
        pendingIds={[]}
        error="取消失败"
        onCancel={onCancel}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText('取消失败')).toBeInTheDocument();
  });
});
