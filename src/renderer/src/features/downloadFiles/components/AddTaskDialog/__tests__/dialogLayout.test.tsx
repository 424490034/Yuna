import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  Body,
  Field,
  Footer,
  Head,
  PreflightInput,
  PreflightPanel,
} from '../styles';
import { StructuredRoot } from '../StructuredLineEditor.styles';

describe('AddTaskDialog 布局', () => {
  it('对话框主体、字段与底部使用更宽松的间距', () => {
    render(
      <>
        <Head data-testid="dialog-head" />
        <Body data-testid="dialog-body">
          <Field data-testid="dialog-field" />
          <PreflightPanel data-testid="dialog-preflight">
            <PreflightInput data-testid="dialog-preflight-input" />
          </PreflightPanel>
        </Body>
        <Footer data-testid="dialog-footer" />
        <StructuredRoot data-testid="dialog-structured" />
      </>,
    );

    expect(screen.getByTestId('dialog-head')).toHaveStyle({
      height: '52px',
      padding: '0 16px 0 20px',
    });
    expect(screen.getByTestId('dialog-body')).toHaveStyle({
      gap: '16px',
      padding: '20px',
      maxHeight: '460px',
    });
    expect(screen.getByTestId('dialog-field')).toHaveStyle({ gap: '8px' });
    expect(screen.getByTestId('dialog-footer')).toHaveStyle({
      gap: '16px',
      padding: '16px 20px',
    });
    expect(screen.getByTestId('dialog-preflight')).toHaveStyle({
      gap: '10px',
      padding: '10px 12px',
    });
    expect(screen.getByTestId('dialog-preflight-input')).toHaveStyle({
      height: '32px',
      padding: '0 10px',
    });
    expect(screen.getByTestId('dialog-structured')).toHaveStyle({ gap: '10px' });
  });
});
