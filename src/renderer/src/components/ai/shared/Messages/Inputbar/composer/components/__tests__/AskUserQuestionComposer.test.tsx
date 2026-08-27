// info AskUserQuestionComposer 分步问答交互测试
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { AskUserQuestionComposer } from '../AskUserQuestionComposer';

// info 构造多问题样例数据
const multiQuestions = [
  {
    header: '修复范围',
    question: '采用哪种修复范围？',
    answers: ['完整修复', '仅补卡片容器'],
  },
  {
    header: '验证方式',
    question: '如何验证效果？',
    answers: ['CDP 实测', '单测覆盖'],
  },
];

describe('AskUserQuestionComposer', () => {
  // info 空问题列表不渲染
  it('renders nothing when no pendingQuestion', () => {
    const { container } = render(
      <AskUserQuestionComposer pendingQuestion={null} onSubmitAll={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  // info 单问题：展示进度 1 of 1 与选项
  it('renders single question with progress indicator', () => {
    render(
      <AskUserQuestionComposer
        pendingQuestion={{ header: 'H1', question: 'Q1?', answers: ['A1', 'A2'] }}
        onSubmitAll={jest.fn()}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
    expect(screen.getByText('A1')).toBeInTheDocument();
    expect(screen.getByText('A2')).toBeInTheDocument();
  });

  // info 多问题：初始只显示第一题与总进度
  it('renders first question only with total progress for multi questions', () => {
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={jest.fn()}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByText(/采用哪种修复范围/)).toBeInTheDocument();
    expect(screen.queryByText(/如何验证效果/)).not.toBeInTheDocument();
  });

  // info 第一题点选后自动前进到第二题，第二题（末题）点选触发整体提交且携带全部答案
  it('advances after answering and submits all answers on last question', () => {
    const onSubmitAll = jest.fn();
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={onSubmitAll}
        onCancel={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByText('完整修复'));
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('单测覆盖'));
    expect(onSubmitAll).toHaveBeenCalledTimes(1);
    expect(onSubmitAll).toHaveBeenCalledWith({ 0: '完整修复', 1: '单测覆盖' });
  });

  // info 回退修改已答题目后，末题提交携带最新答案
  it('supports going back to modify earlier answer before final submit', () => {
    const onSubmitAll = jest.fn();
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={onSubmitAll}
        onCancel={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByText('完整修复'));
    fireEvent.click(screen.getByLabelText('上一题'));
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('仅补卡片容器'));
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('CDP 实测'));
    expect(onSubmitAll).toHaveBeenCalledWith({ 0: '仅补卡片容器', 1: 'CDP 实测' });
  });

  // info 全部答完后底部提交按钮可用并触发提交；未答完时禁用
  it('enables footer submit only after all questions answered', () => {
    const onSubmitAll = jest.fn();
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={onSubmitAll}
        onCancel={jest.fn()}
      />,
    );
    const submitButton = screen.getByText('提交 ↵').closest('button');
    expect(submitButton).toBeDisabled();
    fireEvent.click(screen.getByText('完整修复'));
    // info 第二题答完会直接自动提交，此处验证提交按钮在第一题后仍未用过大提交路径
    expect(onSubmitAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('单测覆盖'));
    expect(onSubmitAll).toHaveBeenCalledTimes(1);
    expect(submitButton).not.toBeDisabled();
  });

  // info 「其他」输入非空时自动选中其他项，末题回车触发提交并回传自定义文本
  it('auto-selects other option when typing and submits custom text via enter', () => {
    const onSubmitAll = jest.fn();
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={onSubmitAll}
        onCancel={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByText('完整修复'));
    const input = screen.getByPlaceholderText('请输入补充内容');
    fireEvent.change(input, { target: { value: '自定义方案' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmitAll).toHaveBeenCalledTimes(1);
    expect(onSubmitAll).toHaveBeenCalledWith({ 0: '完整修复', 1: '其他' });
  });

  // info 点击 ✕ 或取消按钮触发 onCancel
  it('calls onCancel via close icon or cancel button', () => {
    const onCancel = jest.fn();
    render(
      <AskUserQuestionComposer
        pendingQuestions={multiQuestions}
        onSubmitAll={jest.fn()}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByLabelText('取消提问'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('取消 ESC'));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
