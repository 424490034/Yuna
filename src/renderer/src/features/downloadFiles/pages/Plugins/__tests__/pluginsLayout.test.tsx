import React from 'react';
import { render, screen } from '@testing-library/react';
import { DetailHeader, ListRow } from '../styles';
import { ConfigRow, LogRow, PermissionRow, Section } from '../sectionStyles';

describe('Plugins 页面间距', () => {
  it('列表行、详情头部与设置卡片使用舒适间距', () => {
    render(
      <>
        <ListRow data-testid="plugin-list-row" $active={false}>
          row
        </ListRow>
        <DetailHeader data-testid="plugin-detail-header">header</DetailHeader>
        <Section data-testid="plugin-section">
          <ConfigRow data-testid="plugin-config-row">config</ConfigRow>
          <PermissionRow data-testid="plugin-permission-row">
            permission
          </PermissionRow>
          <LogRow data-testid="plugin-log-row">log</LogRow>
        </Section>
      </>,
    );

    expect(screen.getByTestId('plugin-list-row')).toHaveStyle({
      gap: '10px',
      padding: '10px 12px',
    });
    expect(screen.getByTestId('plugin-detail-header')).toHaveStyle({
      gap: '16px',
      padding: '20px 22px 16px',
    });
    expect(screen.getByTestId('plugin-section')).toHaveStyle({
      gap: '14px',
      padding: '18px 22px',
    });
    expect(screen.getByTestId('plugin-config-row')).toHaveStyle({
      gap: '16px',
      padding: '8px 0',
    });
    expect(screen.getByTestId('plugin-permission-row')).toHaveStyle({
      gap: '14px',
      padding: '10px 12px',
    });
    expect(screen.getByTestId('plugin-log-row')).toHaveStyle({
      gap: '12px',
      padding: '9px 12px',
    });
  });
});
