import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DownloadGroupRow } from '../DownloadGroupRow';
import { DEFAULT_COLUMNS } from '../../utils';
import type { DownloadTaskView } from '../../types';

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
  totalBytes: 300,
  completedBytes: 150,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 15,
  dir: '/tmp',
  createdAt: 1,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  childCount: 2,
  completedCount: 1,
  errorCount: 0,
  children: [],
};

describe('DownloadGroupRow', () => {
  it('点击父行打开批次抽屉', () => {
    const onOpen = jest.fn();
    render(
      <DownloadGroupRow
        task={groupRow}
        columns={[...DEFAULT_COLUMNS]}
        selected={false}
        partial={false}
        pending={false}
        focused={false}
        onOpen={onOpen}
        onToggleAll={jest.fn()}
        onAction={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByText('转换引擎安装'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
