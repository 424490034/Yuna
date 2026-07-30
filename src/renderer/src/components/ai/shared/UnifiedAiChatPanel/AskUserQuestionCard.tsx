// info AskUserQuestionCard — 模型向用户提问的结构化选择题卡片（所有 Feature 共用）
import { useState, useMemo, useCallback, type JSX } from 'react';
import { Button, Radio, Checkbox, Input, Tag, Space } from 'antd';
import {
  CheckOutlined,
  LeftOutlined,
  RightOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons';
import {
  CardWrapper,
  CardHeader,
  QuestionText,
  OptionsList,
  OptionItem,
  Navigation,
  CustomInput,
} from './AskUserQuestionCardStyles';

interface AskUserQuestionItem {
  question: string;
  header: string;
  options: Array<{ label: string; description?: string }>;
  multiSelect?: boolean;
}

function parseQuestions(args: Record<string, unknown>): {
  questions: AskUserQuestionItem[];
  answers: Record<string, string>;
} {
  const items = args?.questions;
  if (!Array.isArray(items)) return { questions: [], answers: {} };
  const questions: AskUserQuestionItem[] = items.map((q: unknown) => {
    const item = q as Record<string, unknown>;
    return {
      question: String(item.question ?? ''),
      header: String(item.header ?? ''),
      options: Array.isArray(item.options)
        ? item.options.map((o: unknown) => {
            const opt = o as Record<string, unknown>;
            return {
              label: String(opt.label ?? ''),
              description: opt.description
                ? String(opt.description)
                : undefined,
            };
          })
        : [],
      multiSelect: Boolean(item.multiSelect),
    };
  });
  return {
    questions,
    answers: (args?.answers as Record<string, string>) ?? {},
  };
}

function formatAnswersPayload(
  questions: AskUserQuestionItem[],
  selectedAnswers: Record<number, string[]>,
  customInputs: Record<number, string>,
  showCustomInput: Record<number, boolean>,
): Record<string, string> {
  const payload: Record<string, string> = {};
  questions.forEach((q, idx) => {
    const selected = selectedAnswers[idx] ?? [];
    const custom = customInputs[idx]?.trim();
    if (showCustomInput[idx] && custom) {
      payload[`question_${idx}`] =
        q.multiSelect && selected.length > 0
          ? [
              ...selected.map((s) =>
                String(q.options.findIndex((o) => o.label === s)),
              ),
              custom,
            ].join(',')
          : custom;
    } else if (selected.length > 0) {
      payload[`question_${idx}`] = selected
        .map((s) => String(q.options.findIndex((o) => o.label === s)))
        .join(',');
    }
  });
  return payload;
}

interface AskUserQuestionCardProps {
  toolName: string;
  toolArgs: Record<string, unknown>;
  approvalId: string;
  onSubmit: (approvalId: string, updatedInput: Record<string, unknown>) => void;
  onReject: (approvalId: string) => void;
}

export function AskUserQuestionCard({
  toolName: _toolName,
  toolArgs,
  approvalId,
  onSubmit,
  onReject,
}: AskUserQuestionCardProps): JSX.Element | null {
  const { questions } = useMemo(() => parseQuestions(toolArgs), [toolArgs]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<number, string[]>
  >({});
  const [customInputs, setCustomInputs] = useState<Record<number, string>>({});
  const [showCustomInput, setShowCustomInput] = useState<
    Record<number, boolean>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const totalQuestions = questions.length;
  const currentQuestion = questions[currentIndex];
  const isFirst = currentIndex === 0;
  const isLast = currentIndex === totalQuestions - 1;

  const isCurrentAnswered = useMemo(() => {
    if (!currentQuestion) return false;
    const selected = selectedAnswers[currentIndex] ?? [];
    const custom = customInputs[currentIndex]?.trim();
    return selected.length > 0 || (showCustomInput[currentIndex] && !!custom);
  }, [
    currentQuestion,
    currentIndex,
    selectedAnswers,
    customInputs,
    showCustomInput,
  ]);

  const allAnswered = useMemo(
    () =>
      questions.every((_, idx) => {
        const sel = selectedAnswers[idx] ?? [];
        const cus = customInputs[idx]?.trim();
        return sel.length > 0 || (showCustomInput[idx] && cus);
      }),
    [questions, selectedAnswers, customInputs, showCustomInput],
  );

  const handleSelect = useCallback(
    (questionIndex: number, label: string, checked?: boolean) => {
      const q = questions[questionIndex];
      if (!q) return;
      if (label === '__other__') {
        const show = checked ?? true;
        setShowCustomInput((prev) => ({ ...prev, [questionIndex]: show }));
        if (!show)
          setCustomInputs((prev) => ({ ...prev, [questionIndex]: '' }));
        if (!q.multiSelect)
          setSelectedAnswers((prev) => ({ ...prev, [questionIndex]: [] }));
        return;
      }
      if (q.multiSelect) {
        setSelectedAnswers((prev) => {
          const cur = prev[questionIndex] ?? [];
          return checked
            ? { ...prev, [questionIndex]: [...cur, label] }
            : { ...prev, [questionIndex]: cur.filter((l) => l !== label) };
        });
      } else {
        setShowCustomInput((prev) => ({ ...prev, [questionIndex]: false }));
        setSelectedAnswers((prev) => ({ ...prev, [questionIndex]: [label] }));
        setCustomInputs((prev) => ({ ...prev, [questionIndex]: '' }));
      }
    },
    [questions],
  );

  const handleSubmit = useCallback(async () => {
    if (!allAnswered) return;
    setIsSubmitting(true);
    const answers = formatAnswersPayload(
      questions,
      selectedAnswers,
      customInputs,
      showCustomInput,
    );
    onSubmit(approvalId, { ...toolArgs, answers });
    setIsSubmitting(false);
  }, [
    allAnswered,
    questions,
    selectedAnswers,
    customInputs,
    showCustomInput,
    toolArgs,
    approvalId,
    onSubmit,
  ]);

  const handlePrev = useCallback(() => {
    if (!isFirst) setCurrentIndex((p) => p - 1);
  }, [isFirst]);
  const handleNext = useCallback(() => {
    if (!isLast) setCurrentIndex((p) => p + 1);
  }, [isLast]);

  if (!questions.length || !currentQuestion) {
    return (
      <CardWrapper>
        <span style={{ color: '#faad14', fontSize: 13 }}>
          ⚠️ 模型向你提问，但未能解析问题内容
        </span>
        <Navigation>
          <div />
          <Button size="small" danger onClick={() => onReject(approvalId)}>
            跳过
          </Button>
        </Navigation>
      </CardWrapper>
    );
  }

  const selected = selectedAnswers[currentIndex] ?? [];
  const hasCustom = showCustomInput[currentIndex] ?? false;
  const isMulti = currentQuestion.multiSelect;

  return (
    <CardWrapper>
      <CardHeader>
        <Space size={6}>
          <QuestionCircleOutlined style={{ color: '#1677ff', fontSize: 16 }} />
          <span className="title">模型向你提问</span>
        </Space>
        <span className="progress">
          {currentIndex + 1} / {totalQuestions}
        </span>
      </CardHeader>
      <Tag color="processing" style={{ marginBottom: 8 }}>
        {currentQuestion.header}
      </Tag>
      {isMulti && (
        <Tag color="processing" style={{ marginBottom: 8, marginLeft: 4 }}>
          多选
        </Tag>
      )}
      <QuestionText>{currentQuestion.question}</QuestionText>
      <OptionsList>
        {isMulti ? (
          currentQuestion.options.map((opt) => {
            const isSelected = selected.includes(opt.label);
            return (
              <OptionItem
                key={opt.label}
                $selected={isSelected}
                onClick={() =>
                  handleSelect(currentIndex, opt.label, !isSelected)
                }
              >
                <Checkbox checked={isSelected} />
                <div className="text">
                  <div className="label">{opt.label}</div>
                  {opt.description && (
                    <div className="desc">{opt.description}</div>
                  )}
                </div>
              </OptionItem>
            );
          })
        ) : (
          <Radio.Group
            value={selected[0]}
            onChange={(e) =>
              handleSelect(currentIndex, e.target.value as string)
            }
            style={{ width: '100%' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {currentQuestion.options.map((opt) => {
                const isSelected = selected[0] === opt.label;
                return (
                  <OptionItem
                    key={opt.label}
                    $selected={isSelected}
                    onClick={() => handleSelect(currentIndex, opt.label)}
                  >
                    <Radio value={opt.label} />
                    <div className="text">
                      <div className="label">{opt.label}</div>
                      {opt.description && (
                        <div className="desc">{opt.description}</div>
                      )}
                    </div>
                  </OptionItem>
                );
              })}
            </div>
          </Radio.Group>
        )}
        <OptionItem
          key="__other__"
          $selected={hasCustom}
          onClick={() => handleSelect(currentIndex, '__other__', !hasCustom)}
        >
          {isMulti ? (
            <Checkbox checked={hasCustom} />
          ) : (
            <Radio value="__other__" checked={hasCustom} />
          )}
          <div className="text">
            <div className="label">其他（自定义输入）</div>
          </div>
        </OptionItem>
      </OptionsList>
      {hasCustom && (
        <CustomInput>
          <Input
            placeholder="请输入你的自定义答案…"
            value={customInputs[currentIndex] ?? ''}
            onChange={(e) =>
              setCustomInputs((prev) => ({
                ...prev,
                [currentIndex]: e.target.value,
              }))
            }
            autoFocus
          />
        </CustomInput>
      )}
      <Navigation>
        <Space size="small">
          {totalQuestions > 1 && (
            <Button
              size="small"
              icon={<LeftOutlined />}
              disabled={isFirst}
              onClick={handlePrev}
            >
              上一题
            </Button>
          )}
          {!isLast ? (
            <Button
              type="primary"
              size="small"
              disabled={!isCurrentAnswered}
              onClick={handleNext}
              icon={<RightOutlined />}
              iconPosition="end"
            >
              下一题
            </Button>
          ) : (
            <Button
              type="primary"
              size="small"
              icon={<CheckOutlined />}
              loading={isSubmitting}
              disabled={!allAnswered || isSubmitting}
              onClick={handleSubmit}
            >
              提交
            </Button>
          )}
        </Space>
        <Button size="small" danger onClick={() => onReject(approvalId)}>
          跳过
        </Button>
      </Navigation>
    </CardWrapper>
  );
}
