import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FilesTab } from '../FilesTab';
import type { FileInfo } from '../../../../../../../apis/aria2/query';

/** 修改任务选项 mock */
const changeOptions = jest.fn();

jest.mock('../../../../../../../apis/aria2/query', () => ({
  useChangeTaskOptions: () => [{}, changeOptions],
}));

jest.mock('../../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
    loading: jest.fn(),
    open: jest.fn(),
    confirm: jest.fn(),
  }),
}));

/** 构造文件 */
const createFile = (
  index: number,
  path: string,
  selected = 'false',
): FileInfo => ({
  index: `${index}`,
  path,
  length: '100',
  completedLength: '0',
  selected,
  uris: [],
});

describe('FilesTab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    changeOptions.mockResolvedValue({ data: '' });
  });

  it('全选后按 select-file 保存文件选择', async () => {
    const files = [
      createFile(1, 'movie.mp4'),
      createFile(2, 'music.flac'),
      createFile(3, 'doc.pdf'),
    ];

    render(<FilesTab gid="gid-1" files={files} readOnly={false} />);

    fireEvent.click(screen.getByText('全选'));
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(changeOptions).toHaveBeenCalledWith({
        data: {
          gid: 'gid-1',
          options: { 'select-file': '1-3' },
        },
      });
    });
  });

  it('按类型筛选后只全选当前类型文件', async () => {
    const files = [
      createFile(1, 'movie.mp4'),
      createFile(2, 'music.flac'),
      createFile(3, 'doc.pdf'),
    ];

    render(<FilesTab gid="gid-1" files={files} readOnly={false} />);

    fireEvent.change(screen.getByLabelText('筛选文件类型'), {
      target: { value: 'video' },
    });
    fireEvent.click(screen.getByText('全选'));
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(changeOptions).toHaveBeenCalledWith({
        data: {
          gid: 'gid-1',
          options: { 'select-file': '1' },
        },
      });
    });
  });

  it('展示跳过状态与 aria2 能力边界', () => {
    const files = [
      createFile(1, 'movie.mp4', 'true'),
      createFile(2, 'music.flac', 'false'),
    ];

    render(<FilesTab gid="gid-1" files={files} readOnly={false} />);

    expect(screen.getByText('已跳过')).toBeInTheDocument();
    expect(
      screen.getByText(/逐文件优先级不受支持/),
    ).toBeInTheDocument();
  });

  it('触发重新校验入口', () => {
    const onVerify = jest.fn();
    render(
      <FilesTab
        gid="gid-1"
        files={[
          createFile(1, 'movie.mp4', 'true'),
          createFile(2, 'music.flac', 'false'),
        ]}
        readOnly={false}
        onVerify={onVerify}
      />,
    );

    fireEvent.click(screen.getByText('重新校验'));
    expect(onVerify).toHaveBeenCalledTimes(1);
  });

  it('大文件列表首屏只渲染上限行并可增量加载', () => {
    const files = Array.from({ length: 250 }, (_unused, index) =>
      createFile(index + 1, `movie-${index}.mp4`),
    );

    render(<FilesTab gid="gid-1" files={files} readOnly={false} />);

    expect(screen.getAllByRole('checkbox')).toHaveLength(100);
    expect(screen.getByText('更多')).toBeInTheDocument();

    fireEvent.click(screen.getByText('更多'));
    expect(screen.getAllByRole('checkbox')).toHaveLength(200);

    fireEvent.click(screen.getByText('更多'));
    expect(screen.getAllByRole('checkbox')).toHaveLength(250);
    expect(screen.queryByText('更多')).not.toBeInTheDocument();
  });

  it('只读时展示原因并隐藏保存操作', () => {
    render(
      <FilesTab
        gid="gid-1"
        files={[createFile(1, 'movie.mp4')]}
        readOnly
        readOnlyReason="任务已完成，文件选择只读"
      />,
    );

    expect(screen.getByText('任务已完成，文件选择只读')).toBeInTheDocument();
    expect(screen.queryByText('保存')).not.toBeInTheDocument();
  });
});
