import { render, screen } from '@testing-library/react';
import { AskUserQuestionComposer } from '../AskUserQuestionComposer';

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
});