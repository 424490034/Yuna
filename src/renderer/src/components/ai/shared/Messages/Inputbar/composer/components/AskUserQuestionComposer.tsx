// info 用户提问 Composer 组件
// info 在 Claude Plan 模式下替换主 Inputbar，展示 AskUserQuestion 多选 UI

import React from 'react';
import { Button, Space, Typography } from 'antd';

// info 待回答的用户问题
export interface PendingQuestionInfo {
  question: string;
  answers: string[];
}

// info AskUserQuestionComposer 属性
interface AskUserQuestionComposerProps {
  pendingQuestion: PendingQuestionInfo | null;
  onAnswer: (answer: string) => void;
}

export const AskUserQuestionComposer: React.FC<AskUserQuestionComposerProps> = ({
  pendingQuestion,
  onAnswer,
}) => {
  if (!pendingQuestion) return null;

  return (
    <div>
      <Typography.Text strong>{pendingQuestion.question}</Typography.Text>
      <Space>
        {pendingQuestion.answers.map((answer) => (
          <Button key={answer} onClick={() => onAnswer(answer)}>
            {answer}
          </Button>
        ))}
      </Space>
    </div>
  );
};