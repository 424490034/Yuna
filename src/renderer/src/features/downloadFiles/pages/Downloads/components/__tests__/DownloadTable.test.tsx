import React from 'react';
import { render, screen } from '@testing-library/react';
import { DownloadTable } from '../DownloadTable';
import { DEFAULT_COLUMNS } from '../../utils';
import type { DownloadTaskView } from '../../types';

/** 样例任务 */
const createTask = (): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: Date.now(),
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
});

describe('DownloadTable', () => {
  it('渲染任务名称、状态与进度', () => {
    render(
      <DownloadTable
        tasks={[createTask()]}
        columns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        allColumns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        sortColumn="createdAt"
        sortDirection="desc"
        onSort={jest.fn()}
        onResizeColumn={jest.fn()}
        onToggleColumn={jest.fn()}
        onMoveColumn={jest.fn()}
        selectedIds={[]}
        focusedId={null}
        allSelected={false}
        partiallySelected={false}
        onSelectAll={jest.fn()}
        onRowClick={jest.fn()}
        onToggleRow={jest.fn()}
        onAction={jest.fn()}
        pendingIds={[]}
        height={400}
        loading={false}
        empty={<div>暂无下载任务</div>}
      />,
    );

    expect(screen.getByText('demo.zip')).toBeInTheDocument();
    expect(screen.getByText('下载中')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('表头与行保留固定的选择列和名称列', () => {
    const { container } = render(
      <DownloadTable
        tasks={[createTask()]}
        columns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        allColumns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
        sortColumn="createdAt"
        sortDirection="desc"
        onSort={jest.fn()}
        onResizeColumn={jest.fn()}
        onToggleColumn={jest.fn()}
        onMoveColumn={jest.fn()}
        selectedIds={[]}
        focusedId={null}
        allSelected={false}
        partiallySelected={false}
        onSelectAll={jest.fn()}
        onRowClick={jest.fn()}
        onToggleRow={jest.fn()}
        onAction={jest.fn()}
        pendingIds={[]}
        height={400}
        loading={false}
        empty={<div>暂无下载任务</div>}
      />,
    );

    expect(container.querySelector('[data-frozen="select"]')).not.toBeNull();
    expect(
      container.querySelectorAll('[data-frozen="name"]').length,
    ).toBeGreaterThanOrEqual(2);
  });
});
