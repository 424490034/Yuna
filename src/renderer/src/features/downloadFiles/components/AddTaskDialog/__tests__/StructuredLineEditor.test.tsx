import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { getCurrentLocale, setCurrentLocale } from '../../../i18n';
import { StructuredLineEditor } from '../StructuredLineEditor';

/** 原始语言 */
let originalLocale = getCurrentLocale();

describe('StructuredLineEditor', () => {
  beforeAll(() => {
    originalLocale = getCurrentLocale();
    setCurrentLocale('en');
  });

  afterAll(() => {
    setCurrentLocale(originalLocale);
  });

  it('支持按行新增并回传文本', () => {
    const onChange = jest.fn();
    render(
      <StructuredLineEditor
        mode="headers"
        value="X-A: 1"
        onChange={onChange}
        ariaLabel="Header"
        addLabel="Add header"
        emptyHint="No headers"
      />,
    );

    fireEvent.click(screen.getByText('Add header'));

    expect(onChange).toHaveBeenCalledWith('X-A: 1\n');
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
  });

  it('支持按行删除并回传剩余文本', () => {
    const onChange = jest.fn();
    render(
      <StructuredLineEditor
        mode="headers"
        value={'X-A: 1\nX-B: 2'}
        onChange={onChange}
        ariaLabel="Header"
        addLabel="Add header"
        emptyHint="No headers"
      />,
    );

    fireEvent.click(screen.getAllByLabelText('Remove row')[0]);

    expect(onChange).toHaveBeenCalledWith('X-B: 2');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('在输入行下方就地标记请求头格式错误', () => {
    render(
      <StructuredLineEditor
        mode="headers"
        value="bad-line"
        ariaLabel="Header"
        addLabel="Add header"
        emptyHint="No headers"
      />,
    );

    expect(
      screen.getByText('Header name is invalid; use Name: value'),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('在输入行下方就地标记 URL 解析错误', () => {
    render(
      <StructuredLineEditor
        mode="urls"
        value="not-a-url"
        ariaLabel="Extra link"
        addLabel="Add link"
        emptyHint="No links"
      />,
    );

    expect(screen.getByText('Missing scheme prefix')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});
