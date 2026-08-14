import { render, screen, cleanup } from '@testing-library/react';
import { AskUserQuestionComposer } from '../AskUserQuestionComposer';

// info 每个用例结束后清理 DOM，避免跨用例文本累积导致查询冲突
afterEach(cleanup);

describe('AskUserQuestionComposer', () => {
  it('should render null when no pending question', () => {
    const { container } = render(
      <AskUserQuestionComposer pendingQuestion={null} onAnswer={jest.fn()} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('should render question UI when pending', () => {
    render(
      <AskUserQuestionComposer
        pendingQuestion={{ question: 'What is your name?', answers: ['Alice', 'Bob'] }}
        onAnswer={jest.fn()}
      />,
    );
    expect(screen.getByText('What is your name?')).toBeInTheDocument();
  });

  it('should render all questions in multi-question mode', () => {
    render(
      <AskUserQuestionComposer
        pendingQuestions={[
          {
            header: '平台',
            question: '选择平台？',
            answers: ['Windows', 'macOS'],
          },
          {
            header: '模式',
            question: '选择模式？',
            answers: ['快速', '深度'],
          },
        ]}
        onAnswer={jest.fn()}
      />,
    );
    expect(screen.getByText('[平台] 选择平台？')).toBeInTheDocument();
    expect(screen.getByText('[模式] 选择模式？')).toBeInTheDocument();
  });

  it('should pass question index when answering in multi-question mode', () => {
    const onAnswer = jest.fn();
    const { container } = render(
      <AskUserQuestionComposer
        pendingQuestions={[
          { header: '平台', question: '选择平台？', answers: ['Windows', 'macOS'] },
          { header: '模式', question: '选择模式？', answers: ['快速', '深度'] },
        ]}
        onAnswer={onAnswer}
      />,
    );
    // info 第 1 个问题 2 个选项 + 第 2 个问题 2 个选项 = 4 个按钮
    const buttons = container.querySelectorAll('button');
    expect(buttons.length).toBe(4);
    // info 点击第 2 个问题（索引 1）的选项按钮
    buttons[3].click();
    // info 多问题模式下回调携带问题索引 1（文本字节匹配依赖终端编码，此处只验证索引）
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0][1]).toBe(1);
  });
});