// info 用户提问 Composer 组件
// info 在 Claude Plan 模式下替换主 Inputbar，展示 AskUserQuestion 多选 UI
// info 支持单问题（pendingQuestion）与多问题（pendingQuestions）两种模式

import React from 'react';
import { Button, Space, Typography } from 'antd';

// info 单个待回答的用户问题
export interface PendingQuestionInfo {
  // info 短标签（用于 chip/tag 展示，多问题时显示）
  header?: string;
  // info 问题文本
  question: string;
  // info 可选项列表
  answers: string[];
}

// info AskUserQuestionComposer 属性
interface AskUserQuestionComposerProps {
  // info 单问题模式（兼容旧调用方）
  pendingQuestion?: PendingQuestionInfo | null;
  // info 多问题模式（优先使用）
  pendingQuestions?: PendingQuestionInfo[];
  // info 用户选择回调（多问题时携带问题索引）
  onAnswer: (answer: string, questionIndex?: number) => void;
}

export const AskUserQuestionComposer: React.FC<AskUserQuestionComposerProps> = ({
  pendingQuestion,
  pendingQuestions,
  onAnswer,
}) => {
  // info 问题列表：优先多问题模式，回退单问题模式
  const questionList = pendingQuestions ?? (pendingQuestion ? [pendingQuestion] : []);
  if (questionList.length === 0) return null;

  // info 是否为多问题模式（多问题时显示 header 并携带问题索引）
  const isMulti = questionList.length > 1;

  return (
    <div>
      {questionList.map((q, idx) => (
        <div key={q.header ?? q.question ?? idx}>
          <Typography.Text strong>
            {isMulti && q.header ? `[${q.header}] ` : ''}
            {q.question}
          </Typography.Text>
          <Space>
            {q.answers.map((answer) => (
              <Button
                key={answer}
                onClick={() => onAnswer(answer, isMulti ? idx : undefined)}
              >
                {answer}
              </Button>
            ))}
          </Space>
        </div>
      ))}
    </div>
  );
};
