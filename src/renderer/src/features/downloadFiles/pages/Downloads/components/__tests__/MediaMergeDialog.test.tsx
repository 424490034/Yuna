import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { setCurrentLocale, t } from '../../../../i18n';
import { MediaMergeDialog } from '../MediaMergeDialog';
import type { MediaMergeState } from '../../hooks/useMediaMerge';
import type { MediaDownloadTask } from '../../../../../../apis/aria2/media';

beforeAll(() => {
  setCurrentLocale('zh-CN');
});

/**
 * 构造允许中文字符间空格的按钮名称
 * @param text 按钮文案
 * @returns 匹配正则
 */
const buttonName = (text: string): RegExp =>
  new RegExp(text.split('').join('\\s*'));

/** 测试任务 */
const task: MediaDownloadTask = {
  id: 'media-1',
  url: 'https://cdn.example.com/movie.m3u8',
  kind: 'hls',
  outputPath: 'C:/downloads/movie.mp4',
  filename: 'movie.mp4',
  status: 'completed',
  downloadedBytes: 1,
  speed: '',
  progress: '',
  progressPercent: 100,
  durationMs: 0,
  processedMs: 0,
  error: '',
  sourcePage: '',
  createdAt: 1,
  finishedAt: 2,
};

/** 创建合并状态 */
const createState = (
  overrides: Partial<MediaMergeState> = {},
): MediaMergeState => ({
  task,
  segments: [
    { name: 's1.ts', size: 4 },
    { name: 's2.ts', size: 5 },
  ],
  selected: [],
  filename: '',
  loadingSegments: false,
  submitting: false,
  error: '',
  open: jest.fn(),
  close: jest.fn(),
  toggle: jest.fn(),
  move: jest.fn(),
  setFilename: jest.fn(),
  submit: jest.fn(async () => true),
  ...overrides,
});

describe('MediaMergeDialog', () => {
  it('分片为空时提示无可用分片且确认按钮禁用', () => {
    render(<MediaMergeDialog state={createState({ segments: [] })} />);
    expect(
      screen.getByText(t('No mergeable segments found in this task directory.')),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: buttonName(t('Merge now')) }),
    ).toBeDisabled();
  });

  it('选择分片后展示合并顺序', () => {
    const toggle = jest.fn();
    const state = createState({ selected: ['s2.ts'], toggle });
    render(<MediaMergeDialog state={state} />);
    expect(screen.getAllByText('s2.ts')).not.toHaveLength(0);
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    expect(toggle).toHaveBeenCalledWith('s2.ts');
    expect(
      screen.getByRole('button', { name: buttonName(t('Merge now')) }),
    ).toBeEnabled();
  });

  it('提交中禁用确认与关闭，避免重复提交', () => {
    render(
      <MediaMergeDialog
        state={createState({ selected: ['s1.ts'], submitting: true })}
      />,
    );
    expect(
      screen.getByRole('button', { name: buttonName(t('Merge now')) }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: buttonName(t('Cancel')) }),
    ).toBeDisabled();
  });
});
