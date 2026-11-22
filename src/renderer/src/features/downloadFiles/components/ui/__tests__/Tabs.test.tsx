import React from 'react';
import { render, screen } from '@testing-library/react';
import { DownloaderTabs } from '../Tabs';

describe('DownloaderTabs 布局', () => {
  it('标签栏高度提升到 40px 并保留内层留白', () => {
    render(
      <DownloaderTabs
        items={[
          { key: 'a', label: 'A' },
          { key: 'b', label: 'B' },
        ]}
        value="a"
        onChange={jest.fn()}
      />,
    );

    expect(screen.getByRole('tablist')).toHaveStyle({
      height: '40px',
      padding: '4px',
    });
    expect(screen.getByRole('tab', { name: 'A' })).toHaveStyle({
      padding: '0 14px',
    });
  });
});
