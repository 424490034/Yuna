// info 用户提问 Composer 组件
// info 在 Composer 覆盖层中替换主 Inputbar，展示 AskUserQuestion 分步问答 UI
// info 多问题时每次只展示一题，答完自动前进到下一题，支持上一题回退修改
// info 每个问题固定展示选项 +「其他」输入框；输入其他后自动选中其他项
// info 最后一题作答或底部提交时统一回调 onSubmitAll 一次性提交全部答案
// info 右上角进度指示「n of m」+ 关闭按钮，关闭/取消时回调 onCancel

import React, { useCallback, useMemo, useState } from 'react';
import { Button, Input, Typography } from 'antd';
import {
  DownOutlined,
  CloseOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';

// info「其他」选项固定文本
const OTHER_OPTION_LABEL = '其他';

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
  // info 全部答案提交回调：答案按题目索引映射为「选项文本 或 其他自定义文本」
  onSubmitAll: (answers: Record<number, string>) => void;
  // info 取消回调：用户点击 ✕ 或取消按钮时触发
  onCancel: () => void;
}

// info 根容器卡片（背景使用主题卡片色）
const Wrapper = styled.div`
  position: relative;
  padding: 16px;
  border-radius: 12px;
  border: 0.5px solid var(--border-color, hsl(220 15% 80%));
  background: var(--card, #ffffff);
`;

// info 头部行：问题标题 + 进度指示 + 关闭按钮
const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
`;

// info 问题标题（左下角下拉箭头仅为展开占位样式，与参考图一致）
const TitleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

// info 问题标题文本
const QuestionTitle = styled(Typography.Text)`
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--card-foreground, hsl(220 15% 15%));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 右侧控制区：进度 + 关闭
const ControlsGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// info 进度文本 n of m
const ProgressText = styled.span`
  margin-right: 2px;
  font-size: 12px;
  color: var(--text-tertiary, hsl(220 10% 65%));
  white-space: nowrap;
`;

// info 图标小按钮通用样式
const IconButton = styled(Button)`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-tertiary, hsl(220 10% 65%));
  box-shadow: none;

  &:hover {
    background: var(--hover-bg, hsl(220 20% 92%)) !important;
    color: var(--card-foreground, hsl(220 15% 15%)) !important;
  }
`;

// info 题目主体区（标题带 header 前缀 + 选项列表）
const BodyArea = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 当前题目标题（含 [header] 前缀）
const CurrentQuestionLabel = styled(Typography.Text)`
  display: block;
  margin-bottom: 4px;
  font-size: 13px;
  line-height: 18px;
  color: var(--card-foreground, hsl(220 15% 15%));
`;

// info 选项列表容器
const OptionList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 选项行（按钮样式，全宽靠左排列；label 加粗 + 描述弱化的双层结构由调用方文本自带）
const OptionRow = styled(Button)<{ $active?: boolean }>`
  display: flex;
  height: auto;
  min-height: 36px;
  align-items: center;
  justify-content: flex-start;
  padding: 8px 12px;
  border-radius: 8px;
  border: 0.5px solid
    ${({ $active }) =>
      $active
        ? 'var(--primary, hsl(217 91% 59%))'
        : 'var(--border, hsl(220 15% 88%))'};
  background: ${({ $active }) =>
    $active ? 'var(--primary-light, rgba(22, 119, 255, 0.06))' : 'transparent'};
  color: var(--card-foreground, hsl(220 15% 15%));
  font-size: 13px;
  line-height: 18px;
  text-align: left;
  white-space: normal;

  &:hover {
    background: ${({ $active }) =>
      $active
        ? 'var(--primary-light, rgba(22, 119, 255, 0.06))'
        : 'var(--hover-bg, hsl(220 20% 92%))'} !important;
    border-color: var(--primary, hsl(217 91% 59%));
    color: var(--card-foreground, hsl(220 15% 15%)) !important;
  }
`;

// info 「其他」输入区域
const OtherInputRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
`;

// info 字数统计
const CountText = styled.span`
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary, hsl(220 10% 65%));
`;

// info 底部操作行：取消 + 提交
const FooterRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
`;

// info 分页导航组（上一题 / 下一题）
const NavGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-right: auto;
`;

// info 导航按钮禁用态提示文案
const NAV_PREV_LABEL = '上一题';
const NAV_NEXT_LABEL = '下一题';

// info 单题正文属性
interface StepBodyProps {
  // info 当前问题
  question: PendingQuestionInfo;
  // info 当前题已暂存的答案（选项文本 或 OTHER_OPTION_LABEL）
  draft: string | undefined;
  // info 其他输入框已输入的自定义内容
  otherValue: string;
  // info 选择选项
  onSelect: (label: string) => void;
  // info 修改其他输入框内容
  onOtherChange: (value: string) => void;
  // info 其他输入框按键事件（回车提交）
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

// info 单题正文：渲染当前问题的选项列表 + 其他输入框
const StepBody: React.FC<StepBodyProps> = ({
  question,
  draft,
  otherValue,
  onSelect,
  onOtherChange,
  onKeyDown,
}) => (
  <BodyArea>
    <CurrentQuestionLabel strong>
      {question.header ? `[${question.header}] ` : ''}
      {question.question}
    </CurrentQuestionLabel>
    <OptionList>
      {question.answers.map((answer) => (
        <OptionRow
          key={answer}
          $active={draft === answer}
          onClick={() => onSelect(answer)}
        >
          {answer}
        </OptionRow>
      ))}
      {/* info 其他行：始终展示输入框；有输入时自动视为选中其他项 */}
      <OptionRow
        $active={draft === OTHER_OPTION_LABEL}
        onClick={() => onSelect(OTHER_OPTION_LABEL)}
      >
        {OTHER_OPTION_LABEL}
      </OptionRow>
      <OtherInputRow>
        <Input
          size="small"
          placeholder="请输入补充内容"
          maxLength={500}
          value={otherValue}
          onChange={(event) => onOtherChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <CountText>{otherValue.length}/500</CountText>
      </OtherInputRow>
    </OptionList>
  </BodyArea>
);

// info 分步问答主组件
export const AskUserQuestionComposer: React.FC<AskUserQuestionComposerProps> = ({
  pendingQuestion,
  pendingQuestions,
  onSubmitAll,
  onCancel,
}) => {
  // info 问题列表：优先多问题模式，回退单问题模式
  const questionList = useMemo(
    () => pendingQuestions ?? (pendingQuestion ? [pendingQuestion] : []),
    [pendingQuestions, pendingQuestion],
  );

  // info 当前题索引
  const [stepIndex, setStepIndex] = useState(0);

  // info 各题草稿答案：选项文本，选了其他则为 OTHER_OPTION_LABEL
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  // info 各题其他输入框内容
  const [otherValues, setOtherValues] = useState<Record<number, string>>({});

  // info 边界保护：无问题时不可渲染
  const safeTotal = questionList.length;
  const safeIndex = Math.min(stepIndex, Math.max(safeTotal - 1, 0));

  // info 当前题目对象
  const currentQuestion = questionList[safeIndex];

  // info 选择普通选项：记录草稿；若最后一题则自动收集全部答案提交
  const handleSelectOption = useCallback(
    (label: string) => {
      setDrafts((prev) => ({ ...prev, [safeIndex]: label }));
      if (safeIndex >= safeTotal - 1) {
        onSubmitAll({ ...drafts, [safeIndex]: label });
      } else {
        setStepIndex(safeIndex + 1);
      }
    },
    [safeIndex, safeTotal, drafts, onSubmitAll],
  );

  // info 修改其他输入框：非空时自动选中「其他」；行为与选项点选一致（含末题自动提交）
  const handleOtherChange = useCallback(
    (value: string) => {
      setOtherValues((prev) => ({ ...prev, [safeIndex]: value }));
      const nextDraft = value.trim() ? OTHER_OPTION_LABEL : undefined;
      setDrafts((prev) => {
        const merged = { ...prev };
        if (nextDraft) {
          merged[safeIndex] = nextDraft;
        } else {
          delete merged[safeIndex];
        }
        return merged;
      });
    },
    [safeIndex],
  );

  // info 其他输入框回车：仅在末题且内容非空时触发整体提交
  const handleOtherKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const trimmed = (otherValues[safeIndex] ?? '').trim();
      if (!trimmed) return;
      if (safeIndex >= safeTotal - 1) {
        onSubmitAll({ ...drafts, [safeIndex]: OTHER_OPTION_LABEL });
      }
    },
    [otherValues, safeIndex, safeTotal, drafts, onSubmitAll],
  );

  // info 底部提交：校验全部题目已作答后一次性提交
  const handleSubmit = useCallback(() => {
    if (Object.keys(drafts).length < safeTotal) return;
    onSubmitAll(drafts);
  }, [drafts, safeTotal, onSubmitAll]);

  // info 底部提交是否可用
  const submitReady = useMemo(
    () => Object.keys(drafts).length >= safeTotal && safeTotal > 0,
    [drafts, safeTotal],
  );

  // info 上一题导航
  const goPrev = useCallback(() => {
    setStepIndex((prev) => Math.max(prev - 1, 0));
  }, []);

  // info 下一题导航（仅已答题可向后跳）
  const goNext = useCallback(() => {
    setStepIndex((prev) => {
      if (drafts[prev] === undefined) return prev;
      return Math.min(prev + 1, safeTotal - 1);
    });
  }, [drafts, safeTotal]);

  // info 回车派发到自定义输入时才需要阻止外层快捷键

  if (!currentQuestion) return null;

  return (
    <Wrapper>
      <HeaderRow>
        <TitleGroup>
          <DownOutlined style={{ fontSize: 10, color: 'var(--text-tertiary, hsl(220 10% 65%))' }} />
          <QuestionTitle ellipsis>{currentQuestion.header ?? currentQuestion.question}</QuestionTitle>
        </TitleGroup>
        <ControlsGroup>
          <ProgressText>
            {safeIndex + 1} of {safeTotal}
          </ProgressText>
          <IconButton
            aria-label="取消提问"
            icon={<CloseOutlined style={{ fontSize: 12 }} />}
            onClick={onCancel}
          />
        </ControlsGroup>
      </HeaderRow>

      <StepBody
        question={currentQuestion}
        draft={drafts[safeIndex]}
        otherValue={otherValues[safeIndex] ?? ''}
        onSelect={handleSelectOption}
        onOtherChange={handleOtherChange}
        onKeyDown={handleOtherKeyDown}
      />

      <FooterRow>
        <NavGroup>
          <IconButton
            aria-label={NAV_PREV_LABEL}
            disabled={safeIndex === 0}
            icon={<LeftOutlined style={{ fontSize: 11 }} />}
            onClick={goPrev}
          />
          <IconButton
            aria-label={NAV_NEXT_LABEL}
            disabled={safeIndex >= safeTotal - 1 || drafts[safeIndex] === undefined}
            icon={<RightOutlined style={{ fontSize: 11 }} />}
            onClick={goNext}
          />
        </NavGroup>
        <Button size="small" onClick={onCancel}>
          取消 ESC
        </Button>
        <Button type="primary" size="small" disabled={!submitReady} onClick={handleSubmit}>
          提交 ↵
        </Button>
      </FooterRow>
    </Wrapper>
  );
};
