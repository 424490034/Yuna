import React from 'react';
import { render, screen } from '@testing-library/react';
import { ListRoot, RowBody, RowRoot } from '../styles';

describe('Notifications 通知间距', () => {
  it('列表容器与通知行提供舒适的行高和内边距', () => {
    render(
      <ListRoot data-testid="notification-list">
        <RowRoot data-testid="notification-row" $unread>
          <RowBody data-testid="notification-body">body</RowBody>
        </RowRoot>
      </ListRoot>,
    );

    expect(screen.getByTestId('notification-list')).toHaveStyle({
      borderRadius: '8px',
      paddingBottom: '10px',
    });
    expect(screen.getByTestId('notification-row')).toHaveStyle({
      gap: '12px',
      minHeight: '76px',
      padding: '14px 12px 14px 16px',
    });
    expect(screen.getByTestId('notification-body')).toHaveStyle({
      lineHeight: '1.6',
    });
  });
});
