// info AskUserQuestion Composer 组件
// info 用于 agent 向用户提问时的交互界面，支持单选题/多选题和自定义回答

import type { ReactNode } from 'react';
import React, { useCallback, useMemo, useState } from 'react';
import { Button, Checkbox, Input } from 'antd';
import { ArrowRight, ChevronLeft, ChevronRight, Pencil, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { ComposerOverride } from '../ComposerContext';
import type {
  AskUserQuestionComposerRequest,
  AskUserQuestionToolInput,
  MessageToolApprovalMatch,
} from './askUserQuestionComposerRequest';

// info 重新导出类型
export type { AskUserQuestionComposerRequest } from './askUserQuestionComposerRequest';

// info 消息工具审批输入
interface MessageToolApprovalInput {
  // info 审批匹配
  match: MessageToolApprovalMatch;
  // info 是否批准
  approved: boolean;
  // info 更新后的输入（可选）
  updatedInput?: AskUserQuestionToolInput;
  // info 拒绝原因（可选）
  reason?: string;
}

// info 简单 className 合并工具
function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

// info AskUserQuestionComposer 属性
export interface AskUserQuestionComposerProps {
  // info 请求数据
  request: AskUserQuestionComposerRequest;
  // info 响应回调
  onRespond: (input: MessageToolApprovalInput) => void | Promise<void>;
  // info 样式类名
  className?: string;
}

// info 按索引存储的回答
type AnswersByIndex = Record<number, string[]>;

// info 创建覆盖层选项
interface AskUserQuestionComposerOverrideOptions {
  // info 请求数据
  request: AskUserQuestionComposerRequest;
  // info 响应回调
  onRespond: (input: MessageToolApprovalInput) => void | Promise<void>;
}

// info 创建 AskUserQuestion Composer 覆盖层
export function createAskUserQuestionComposerOverride({
  request,
  onRespond,
}: AskUserQuestionComposerOverrideOptions): ComposerOverride {
  return {
    id: `ask-user-question:${request.approvalId}`,
    priority: 100,
    render: ({ className }: { className?: string }): ReactNode => (
      <AskUserQuestionComposer request={request} onRespond={onRespond} className={className} />
    ),
  };
}

// info AskUserQuestion Composer 组件
export default function AskUserQuestionComposer({
  request,
  onRespond,
  className,
}: AskUserQuestionComposerProps): React.ReactElement | null {
  const { t } = useTranslation();
  const questions = request.input.questions;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<AnswersByIndex>({});
  const [customAnswers, setCustomAnswers] = useState<Record<number, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // info 当前问题
  const currentQuestion = questions[currentIndex];
  // info 总问题数
  const totalQuestions = questions.length;
  // info 是否第一个问题
  const isFirstQuestion = currentIndex === 0;
  // info 是否最后一个问题
  const isLastQuestion = currentIndex === totalQuestions - 1;
  // info 当前自定义回答
  const currentCustomAnswer = customAnswers[currentIndex] ?? '';
  // info 当前自定义回答文本
  const currentCustomAnswerText = currentCustomAnswer.trim();

  // info 检查指定索引是否有回答
  const hasAnswerAt = useCallback(
    (index: number, answersByIndex: AnswersByIndex = selectedAnswers) => {
      const selected = answersByIndex[index] ?? [];
      return selected.length > 0;
    },
    [selectedAnswers],
  );

  // info 检查是否有任何回答
  const hasAnyAnswer = useCallback(
    (answersByIndex: AnswersByIndex = selectedAnswers) =>
      questions.some((_, index) => hasAnswerAt(index, answersByIndex)),
    [hasAnswerAt, questions, selectedAnswers],
  );

  // info 当前问题的已选选项
  const selectedForCurrent = selectedAnswers[currentIndex] ?? [];
  // info 是否有任何已选回答
  const hasAnySelectedAnswer = useMemo(() => hasAnyAnswer(selectedAnswers), [hasAnyAnswer, selectedAnswers]);
  // info 自定义操作是否提交全部
  const customActionSubmitsAll = isLastQuestion && (hasAnySelectedAnswer || !!currentCustomAnswerText);

  // info 构建回答映射
  const buildAnswers = useCallback(
    (answersByIndex: AnswersByIndex = selectedAnswers) => {
      const answers: Record<string, string> = {};

      questions.forEach((question, index) => {
        const values = answersByIndex[index] ?? [];

        if (values.length > 0) {
          answers[question.question] = values.join(', ');
        }
      });

      return answers;
    },
    [questions, selectedAnswers],
  );

  // info 发送响应
  const respond = useCallback(
    async (input: MessageToolApprovalInput) => {
      setIsSubmitting(true);
      try {
        await onRespond(input);
      } catch (error) {
        console.error('[AskUserQuestionComposer] Failed to send response', error, {
          approvalId: request.approvalId,
          messageId: request.messageId,
          toolCallId: request.toolCallId,
        });
        toast.error(t('agent.toolPermission.error.sendFailed'));
        setIsSubmitting(false);
      }
    },
    [onRespond, request.approvalId, request.messageId, request.toolCallId, t],
  );

  // info 提交回答
  const submitAnswers = useCallback(
    async (answersByIndex: AnswersByIndex = selectedAnswers) => {
      if (!hasAnyAnswer(answersByIndex) || isSubmitting) return;

      await respond({
        match: request.match,
        approved: true,
        updatedInput: {
          ...request.input,
          answers: buildAnswers(answersByIndex),
        },
      });
    },
    [buildAnswers, hasAnyAnswer, isSubmitting, request.input, request.match, respond, selectedAnswers],
  );

  // info 关闭（拒绝）
  const handleDismiss = useCallback(async () => {
    if (isSubmitting) return;

    await respond({
      match: request.match,
      approved: false,
      reason: 'User dismissed AskUserQuestion',
    });
  }, [isSubmitting, request.match, respond]);

  // info 完成当前问题
  const completeCurrentQuestion = useCallback(
    (answersByIndex: AnswersByIndex) => {
      if (isLastQuestion) {
        void submitAnswers(answersByIndex);
        return;
      }

      setCurrentIndex((index) => Math.min(totalQuestions - 1, index + 1));
    },
    [isLastQuestion, submitAnswers, totalQuestions],
  );

  // info 选择选项
  const handleSelectOption = useCallback(
    (label: string) => {
      const isMultiSelect = currentQuestion?.multiSelect;
      if (!currentQuestion || isSubmitting) return;

      const current = selectedAnswers[currentIndex] ?? [];
      const nextForCurrent = isMultiSelect
        ? current.includes(label)
          ? current.filter((value) => value !== label)
          : [...current, label]
        : [label];
      const nextSelectedAnswers = { ...selectedAnswers, [currentIndex]: nextForCurrent };

      setSelectedAnswers(nextSelectedAnswers);
      if (!isMultiSelect) completeCurrentQuestion(nextSelectedAnswers);
    },
    [completeCurrentQuestion, currentIndex, currentQuestion, isSubmitting, selectedAnswers],
  );

  // info 自定义操作
  const handleCustomAction = useCallback(async () => {
    if (isSubmitting) return;

    if (currentCustomAnswerText) {
      const nextSelectedAnswers = { ...selectedAnswers, [currentIndex]: [currentCustomAnswerText] };
      setSelectedAnswers(nextSelectedAnswers);
      completeCurrentQuestion(nextSelectedAnswers);
      return;
    }

    if (customActionSubmitsAll) {
      await submitAnswers(selectedAnswers);
      return;
    }

    if (!isLastQuestion) setCurrentIndex((index) => index + 1);
  }, [
    completeCurrentQuestion,
    currentCustomAnswerText,
    currentIndex,
    customActionSubmitsAll,
    isLastQuestion,
    isSubmitting,
    selectedAnswers,
    submitAnswers,
  ]);

  // info 无当前问题时不渲染
  if (!currentQuestion) return null;

  return (
    <div
      data-composer-viewport-inset-target=""
      className={cn('pointer-events-auto relative z-2 flex flex-col px-4.5 pt-0 pb-4.5', className)}>
      <div
        className="rounded-[17px] border-[0.5px] border-gray-200 p-2.5 backdrop-blur"
        style={{ backgroundColor: 'color-mix(in srgb, var(--background) 88%, transparent)' }}>
        <div className="flex items-center justify-between gap-3 px-1">
          <h2 className="line-clamp-1 min-w-0 flex-1 font-semibold text-sm leading-5">
            {currentQuestion.question}
          </h2>

          <div className="flex shrink-0 items-center gap-0.5 text-gray-400">
            <Button
              type="text"
              size="small"
              className="!h-7 !w-7 !shadow-none"
              aria-label={t('agent.askUserQuestion.previous')}
              disabled={isFirstQuestion || isSubmitting}
              onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}>
              <ChevronLeft className="size-4" />
            </Button>
            <span className="min-w-11 text-center text-xs">
              {t('agent.askUserQuestion.progress', { current: currentIndex + 1, total: totalQuestions })}
            </span>
            <Button
              type="text"
              size="small"
              className="!h-7 !w-7 !shadow-none"
              aria-label={isLastQuestion ? t('agent.askUserQuestion.submit') : t('agent.askUserQuestion.next')}
              disabled={(isLastQuestion && !hasAnySelectedAnswer) || isSubmitting}
              onClick={
                isLastQuestion
                  ? () => void submitAnswers()
                  : () => setCurrentIndex((index) => Math.min(totalQuestions - 1, index + 1))
              }>
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="text"
              size="small"
              className="!h-7 !w-7 !shadow-none"
              aria-label={t('agent.askUserQuestion.close')}
              disabled={isSubmitting}
              onClick={handleDismiss}>
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="mt-2 flex flex-col gap-1.5">
          {currentQuestion.options.map((option, optionIndex) => {
            const isSelected = selectedForCurrent.includes(option.label);

            return (
              <Button
                key={`${option.label}-${optionIndex}`}
                type="text"
                className={cn(
                  'group !h-auto !min-h-11 !w-full !justify-start !gap-3 !whitespace-normal !rounded-[12px] !px-3 !py-2 !text-left !shadow-none',
                  isSelected && '!bg-gray-100',
                )}
                disabled={isSubmitting}
                aria-pressed={isSelected}
                onClick={() => handleSelectOption(option.label)}>
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-full font-semibold text-sm transition-colors',
                    isSelected
                      ? 'bg-gray-800 text-white'
                      : 'bg-gray-100 text-gray-400 group-hover:bg-gray-800 group-hover:text-white',
                  )}>
                  {optionIndex + 1}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-sm leading-5">{option.label}</span>
                  {option.description && (
                    <span className="block truncate font-medium text-gray-400 text-xs leading-4">
                      {option.description}
                    </span>
                  )}
                </span>

                {currentQuestion.multiSelect ? (
                  <Checkbox
                    checked={isSelected}
                    aria-hidden="true"
                    tabIndex={-1}
                    className="pointer-events-none"
                  />
                ) : (
                  <ArrowRight
                    className={cn(
                      'size-4 shrink-0 text-gray-400 transition-opacity',
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                    )}
                  />
                )}
              </Button>
            );
          })}
        </div>

        <div className="mt-2 flex items-center gap-2 border-t border-gray-100 pt-2">
          <div className="relative min-w-0 flex-1">
            <Pencil className="-translate-y-1/2 absolute top-1/2 left-3 size-3.5 text-gray-400" />
            <Input
              value={currentCustomAnswer}
              disabled={isSubmitting}
              placeholder={t('agent.askUserQuestion.customPlaceholder')}
              className="!h-9 !rounded-full !border-transparent !bg-gray-100 !pl-9 !text-sm !shadow-none"
              onChange={(event) =>
                setCustomAnswers((prev) => ({
                  ...prev,
                  [currentIndex]: event.target.value,
                }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void handleCustomAction();
                }
              }}
            />
          </div>
          <Button
            type="text"
            className="!h-9 !px-2.5 !font-semibold !text-gray-400 !text-sm !shadow-none hover:!text-gray-800"
            loading={customActionSubmitsAll && isSubmitting}
            disabled={isSubmitting}
            onClick={handleCustomAction}>
            {currentCustomAnswerText || customActionSubmitsAll
              ? t('agent.askUserQuestion.submit')
              : t('agent.askUserQuestion.skip')}
          </Button>
        </div>
      </div>
    </div>
  );
}