import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { ActivityTab } from '../ActivityTab';

jest.mock('../../../../../../../apis/aria2/downloader', () => {
  const samples: never[] = [];
  const fetchTaskActivity = jest.fn(async () => ({ data: { samples } }));

  return {
    useQueryTaskActivity: () => [{}, fetchTaskActivity],
  };
});

describe('ActivityTab 布局', () => {
  it('时间线使用更高的可视区域与舒适内边距', async () => {
    await act(async () => {
      render(<ActivityTab gid="gid-1" events={[]} />);
    });

    expect(screen.getByTestId('activity-timeline')).toHaveStyle({
      maxHeight: '200px',
      padding: '12px',
      gap: '8px',
    });
  });
});
