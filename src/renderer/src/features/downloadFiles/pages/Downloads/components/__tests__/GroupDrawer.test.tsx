import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { GroupDrawer } from '../GroupDrawer';
import type { DownloadTaskView } from '../../types';

/** 子任务 */
const child = (overrides: Partial<DownloadTaskView>): DownloadTaskView => ({
  id: 'child',
  name: 'a.bin',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 100,
  completedBytes: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 5,
  dir: '/tmp',
  createdAt: 1,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  ...overrides,
});

/** 批次父行 */
const groupRow: DownloadTaskView = {
  id: 'group:dlg_1',
  groupId: 'dlg_1',
  isGroup: true,
  group: {
    id: 'dlg_1',
    kind: 'filee.engine',
    source: 'ide.filee.engine',
    title: '转换引擎安装',
    createdAt: 1,
  },
  name: '转换引擎安装',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中 1/2',
  totalBytes: 200,
  completedBytes: 50,
  downloadSpeed: 20,
  uploadSpeed: 0,
  connections: 2,
  etaSeconds: 7,
  dir: '/tmp',
  createdAt: 1,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  childCount: 2,
  completedCount: 0,
  errorCount: 0,
  children: [child({ id: 'a', name: 'a.bin' }), child({ id: 'b', name: 'b.bin' })],
};

describe('GroupDrawer', () => {
  it('展示子任务并支持独立选择', () => {
    const onToggleChild = jest.fn();
    render(
      <GroupDrawer
        open
        group={groupRow}
        selectedIds={[]}
        focusedId={null}
        pendingIds={[]}
        onClose={jest.fn()}
        onToggleChild={onToggleChild}
        onChildClick={jest.fn()}
        onAction={jest.fn()}
        onGroupAction={jest.fn()}
      />,
    );
    expect(screen.getByText('a.bin')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/a\.bin/));
    expect(onToggleChild).toHaveBeenCalledWith('a');
  });
});
