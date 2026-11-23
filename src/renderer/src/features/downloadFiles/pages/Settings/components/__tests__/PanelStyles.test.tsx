import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  Divider,
  PanelBody,
  PanelSection,
  Row,
  RowHint,
  StatusCard,
} from '../PanelStyles';

describe('Settings 面板间距', () => {
  it('面板、字段行与状态卡片使用舒适间距', () => {
    render(
      <PanelBody data-testid="panel-body">
        <PanelSection data-testid="panel-section">
          <Row data-testid="panel-row">
            <RowHint data-testid="panel-hint">hint</RowHint>
          </Row>
          <StatusCard data-testid="panel-status">status</StatusCard>
          <Divider data-testid="panel-divider" />
        </PanelSection>
      </PanelBody>,
    );

    expect(screen.getByTestId('panel-body')).toHaveStyle({ gap: '20px' });
    expect(screen.getByTestId('panel-section')).toHaveStyle({ gap: '14px' });
    expect(screen.getByTestId('panel-row')).toHaveStyle({
      gap: '16px',
      padding: '8px 0',
    });
    expect(screen.getByTestId('panel-hint')).toHaveStyle({ lineHeight: '1.6' });
    expect(screen.getByTestId('panel-status')).toHaveStyle({
      gap: '8px',
      padding: '12px 14px',
    });
    expect(screen.getByTestId('panel-divider')).toHaveStyle({ margin: '8px 0' });
  });
});
