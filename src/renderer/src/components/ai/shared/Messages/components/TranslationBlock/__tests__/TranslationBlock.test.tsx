// info TranslationBlock 组件测试 - 验证翻译块渲染与原文/译文切换
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { DataTranslationPart, TranslationPartData } from '../../../../types/parts';
import { TranslationBlock } from '../TranslationBlock';

/** 构建测试用 DataTranslationPart 工厂函数（载荷位于 data 字段） */
function makeTranslationPart(
  overrides: Partial<TranslationPartData> = {},
): DataTranslationPart {
  return {
    id: 'test-translation',
    type: 'data-translation',
    timestamp: Date.now(),
    data: {
      sourceText: 'Hello World',
      translatedText: '你好世界',
      targetLanguage: '中文',
      sourceLanguage: 'English',
      ...overrides,
    },
  };
}

describe('TranslationBlock', () => {
  // info 测试 1: 默认显示译文
  it('默认显示译文', () => {
    const part = makeTranslationPart();
    render(<TranslationBlock part={part} />);
    expect(screen.getByText('你好世界')).toBeInTheDocument();
  });

  // info 测试 2: 显示目标语言标签
  it('显示目标语言标签', () => {
    const part = makeTranslationPart({ targetLanguage: '日语' });
    render(<TranslationBlock part={part} />);
    expect(screen.getByText('日语')).toBeInTheDocument();
  });

  // info 测试 3: 点击切换按钮显示原文
  it('点击切换按钮显示原文', () => {
    const part = makeTranslationPart();
    render(<TranslationBlock part={part} />);
    // info 默认显示译文，不显示原文
    expect(screen.queryByText('Hello World')).not.toBeInTheDocument();
    // info 点击"原文"按钮
    fireEvent.click(screen.getByText('原文'));
    expect(screen.getByText('Hello World')).toBeInTheDocument();
    expect(screen.queryByText('你好世界')).not.toBeInTheDocument();
  });

  // info 测试 4: 再次点击切换回译文
  it('再次点击切换回译文', () => {
    const part = makeTranslationPart();
    render(<TranslationBlock part={part} />);
    // info 切换到原文
    fireEvent.click(screen.getByText('原文'));
    // info 再切换回译文
    fireEvent.click(screen.getByText('译文'));
    expect(screen.getByText('你好世界')).toBeInTheDocument();
  });

  // info 测试 5: 显示源语言标签（如果提供）
  it('显示源语言标签', () => {
    const part = makeTranslationPart({ sourceLanguage: 'English' });
    render(<TranslationBlock part={part} />);
    expect(screen.getByText('English')).toBeInTheDocument();
  });

  // info 测试 6: 无源语言时不崩溃
  it('无源语言时不崩溃', () => {
    const part = makeTranslationPart({ sourceLanguage: undefined });
    render(<TranslationBlock part={part} />);
    expect(screen.getByText('你好世界')).toBeInTheDocument();
  });
});
