import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { UpdateNotice } from '../components/UpdateNotice';
import type { AutoUpdateStatus } from '../types';

/** 渲染详情卡并注入默认操作替身 */
function renderNotice(
  status: AutoUpdateStatus,
  downloading = false,
  installing = false,
) {
  const onDownload = jest.fn();
  const onRequestInstall = jest.fn();
  render(
    <UpdateNotice
      status={status}
      downloading={downloading}
      installing={installing}
      onDownload={onDownload}
      onRequestInstall={onRequestInstall}
    />,
  );
  return { onDownload, onRequestInstall };
}

describe('系统更新详情卡', () => {
  it('展示可用版本与发布说明并触发下载', () => {
    const { onDownload } = renderNotice({
      state: 'available',
      info: { version: '1.2.3', releaseNotes: '稳定性改进\n修复更新问题' },
    });
    expect(screen.getByText('发现新版本 v1.2.3')).toBeInTheDocument();
    expect(screen.getByText(/修复更新问题/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '立即下载' }));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('下载中展示百分比、进度条、字节与速度', () => {
    renderNotice({
      state: 'downloading',
      progress: {
        percent: 50,
        bytesPerSecond: 2048,
        total: 2048,
        transferred: 1024,
      },
    });
    expect(screen.getByText('正在下载更新 50.0%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: '更新下载进度' }),
    ).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('1.0 KB / 2.0 KB')).toBeInTheDocument();
    expect(screen.getByText('2.0 KB/s')).toBeInTheDocument();
  });

  it('下载暂停时展示暂停进度与下载中心操作提示', () => {
    renderNotice({
      state: 'paused',
      progress: {
        percent: 35,
        bytesPerSecond: 0,
        total: 2048,
        transferred: 720,
      },
    });
    expect(screen.getByText('更新下载已暂停 35.0%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: '更新下载暂停进度' }),
    ).toHaveAttribute('aria-valuenow', '35');
    expect(
      screen.getByText('可在下载中心继续、取消或重试该任务。'),
    ).toBeInTheDocument();
  });

  it('下载完成后由用户主动发起重启确认', () => {
    const { onRequestInstall } = renderNotice({
      state: 'downloaded',
      platform: 'win32',
      isSigned: true,
    });
    expect(screen.getByText('更新已下载完成')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '立即重启' }));
    expect(onRequestInstall).toHaveBeenCalledTimes(1);
  });

  it('更新错误展示可读消息并通过 alert 暴露', () => {
    renderNotice({ state: 'error', message: '网络不可用，请稍后重试' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      '网络不可用，请稍后重试',
    );
  });

  it('空闲、检查中与无更新状态不渲染多余详情卡', () => {
    const view = render(
      <UpdateNotice
        status={{ state: 'checking' }}
        downloading={false}
        installing={false}
        onDownload={jest.fn()}
        onRequestInstall={jest.fn()}
      />,
    );
    expect(view.container).toBeEmptyDOMElement();
    for (const status of [
      { state: 'idle' } as const,
      { state: 'not-available' } as const,
      { state: 'not-available', reason: 'unsupported' } as const,
    ]) {
      view.rerender(
        <UpdateNotice
          status={status}
          downloading={false}
          installing={false}
          onDownload={jest.fn()}
          onRequestInstall={jest.fn()}
        />,
      );
      expect(view.container).toBeEmptyDOMElement();
    }
  });
});
