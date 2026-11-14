import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import { UrlDiagnostics } from '../UrlDiagnostics';

describe('UrlDiagnostics', () => {
  it('展示逐行状态并提供修正入口', () => {
    const lines = analyzeDownloadInput(
      'https://a/f\nhttps://b/dir\\file\nnot-a-url',
    );
    const onCorrect = jest.fn();
    render(
      <UrlDiagnostics lines={lines} onCorrect={onCorrect} />,
    );

    expect(screen.getByText('可提交 1 条')).toBeInTheDocument();
    expect(screen.getByText('待修正 1 条')).toBeInTheDocument();
    expect(screen.getByText('已拒绝 1 条')).toBeInTheDocument();
    expect(screen.getByText('第 2 行')).toBeInTheDocument();
    expect(screen.getByText('反斜杠可能改变下载目标')).toBeInTheDocument();

    fireEvent.click(screen.getByText('将反斜杠改为路径分隔符'));
    expect(onCorrect).toHaveBeenCalledWith(
      expect.objectContaining({ line: 1 }),
      expect.objectContaining({ action: 'usePathSeparators' }),
    );
  });
});
