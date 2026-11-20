import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  DetailRow,
  HeaderRow,
  Row,
  Section,
  SourceRow,
} from '../components/styles';

describe('Trackers 列表与卡片间距', () => {
  it('列表行、表头与详情卡片使用更宽松的高度', () => {
    render(
      <>
        <HeaderRow data-testid="tracker-header-row" $columns="1fr">
          header
        </HeaderRow>
        <Row data-testid="tracker-row" $columns="1fr">
          row
        </Row>
        <Section data-testid="tracker-section">
          <DetailRow data-testid="tracker-detail-row">detail</DetailRow>
          <SourceRow data-testid="tracker-source-row">source</SourceRow>
        </Section>
      </>,
    );

    expect(screen.getByTestId('tracker-header-row')).toHaveStyle({
      minHeight: '38px',
    });
    expect(screen.getByTestId('tracker-row')).toHaveStyle({
      gap: '14px',
      minHeight: '44px',
      padding: '8px 14px',
    });
    expect(screen.getByTestId('tracker-section')).toHaveStyle({
      gap: '12px',
      padding: '16px',
    });
    expect(screen.getByTestId('tracker-detail-row')).toHaveStyle({
      gap: '14px',
      minHeight: '40px',
      padding: '10px 14px',
    });
    expect(screen.getByTestId('tracker-source-row')).toHaveStyle({
      gap: '12px',
      minHeight: '38px',
      padding: '8px 12px',
    });
  });
});
