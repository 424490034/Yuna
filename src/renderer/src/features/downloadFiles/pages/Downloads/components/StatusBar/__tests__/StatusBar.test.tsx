import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatusBarView } from '../index';
import type { StatusBarSources } from '../types';

/** 完整数据源 */
const sources: StatusBarSources = {
  downloadLimit: 1_048_576,
  uploadLimit: 0,
  downloadSpeed: 2_097_152,
  uploadSpeed: 1_048_576,
  engine: 'ready',
  engineDetail: {
    online: true,
    isRunning: true,
    rpcReady: true,
    version: '1.37.0',
    port: 6800,
    pid: 100,
    reason: '',
  },
  nat: 'mapped',
};

describe('StatusBarView', () => {
  it('渲染限速、速度、NAT 与引擎徽标', () => {
    render(<StatusBarView sources={sources} compact={false} />);

    expect(screen.getByText(/限速 ↓1\.0 MB\/s ↑不限/)).toBeInTheDocument();
    expect(screen.getByText('2.0 MB/s')).toBeInTheDocument();
    expect(screen.getByText('1.0 MB/s')).toBeInTheDocument();
    expect(screen.getByText('NAT 已映射')).toBeInTheDocument();
    expect(screen.getByText('引擎 就绪')).toBeInTheDocument();
  });

  it('数据源缺失时显示未知而不是伪造数值', () => {
    render(
      <StatusBarView
        sources={{
          downloadLimit: null,
          uploadLimit: null,
          downloadSpeed: null,
          uploadSpeed: null,
          engine: 'unknown',
          engineDetail: {
            online: false,
            isRunning: false,
            rpcReady: false,
            version: '',
            port: 0,
            reason: '',
          },
          nat: 'unknown',
        }}
        compact={false}
      />,
    );

    expect(screen.getByText('限速 未知')).toBeInTheDocument();
    expect(screen.getAllByText('未知')).toHaveLength(2);
    expect(screen.getByText('NAT 未知')).toBeInTheDocument();
    expect(screen.getByText('引擎 未知')).toBeInTheDocument();
  });

  it('窄屏折叠为 Popover 并展示全部状态', async () => {
    render(<StatusBarView sources={sources} compact />);

    expect(
      screen.getByRole('button', { name: '下载状态详情' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下载状态详情' }));

    expect(await screen.findByText('传输速度')).toBeInTheDocument();
    expect(screen.getByText('下载限速')).toBeInTheDocument();
    expect(screen.getByText('NAT')).toBeInTheDocument();
    expect(screen.getByText('引擎')).toBeInTheDocument();
    expect(screen.getAllByText('NAT 已映射').length).toBeGreaterThan(0);
  });
});
