/**
 * SubtitleFlow 主持人编排渲染测试（Task 3.2）：AI 气泡角色 chip、无 speaker 回归、状态条角色插值。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { DiscussionMessage } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SubtitleFlow } from '../../../../../../../agent-chat/src/voice-discussion/components/SubtitleFlow';

/** SubtitleFlow 最小入参（无 pending / 无重试交互） */
function baseProps(overrides: { agentWorking?: boolean; agentWorkingSpeaker?: DiscussionMessage['speaker'] } = {}) {
  return {
    messages: [] as DiscussionMessage[],
    streamingText: '',
    phase: 'listening' as const,
    speaking: false,
    agentWorking: false,
    agentWorkingSpeaker: null,
    progressSentenceId: -1,
    pending: null,
    scrollPendingTick: 0,
    onConfirmPending: jest.fn(),
    onRetrySegment: jest.fn(),
    ...overrides,
  };
}

/** 渲染字幕流（I18nProvider 包裹） */
function renderFlow(props: ReturnType<typeof baseProps>, messages: DiscussionMessage[]) {
  return render(
    <I18nProvider>
      <SubtitleFlow {...props} messages={messages} />
    </I18nProvider>,
  );
}

/** AI 消息带 speaker 时渲染角色名 chip */
test('带 speaker 消息渲染 chip', () => {
  renderFlow(
    baseProps(),
    [{ id: 'a1', role: 'assistant', kind: 'text', text: '方案如下', createdAt: 1, speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' } }],
  );
  const chip = screen.getByText('前端专家');
  expect(chip).toBeInTheDocument();
  expect(chip.className).toContain('ref-vc-chip');
  expect(chip.className).toContain('ref-vc-chip--frontend');
});

/** 主持人消息 chip 用主持人强调类 */
test('主持人消息 chip 强调类', () => {
  renderFlow(
    baseProps(),
    [{ id: 'm1', role: 'assistant', kind: 'text', text: '先聚焦首屏', createdAt: 1, speaker: { id: 'mod', name: '主持人', roleType: 'moderator' } }],
  );
  expect(screen.getByText('主持人').className).toContain('ref-vc-chip--moderator');
});

/** 无 speaker 消息不渲染 chip（回归现状） */
test('无 speaker 消息无 chip', () => {
  renderFlow(baseProps(), [{ id: 'a2', role: 'assistant', kind: 'text', text: '普通回答', createdAt: 1 }]);
  expect(containerChipCount()).toBe(0);
});

/** 用户消息即使带 speaker 也不渲染 chip（chip 只标注 AI 发言角色） */
test('用户消息无 chip', () => {
  renderFlow(
    baseProps(),
    [{ id: 'u1', role: 'user', kind: 'text', text: '用户问题', createdAt: 1, speaker: { id: 'me', name: '我', roleType: 'custom' } }],
  );
  expect(containerChipCount()).toBe(0);
});

/** agent-working 带角色时状态条显示「{角色名} 正在查询…」 */
test('agent-working 带角色状态条插值', () => {
  renderFlow(baseProps({ agentWorking: true, agentWorkingSpeaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' } }), []);
  expect(screen.getByText('前端专家 正在查询…')).toBeInTheDocument();
});

/** agent-working 无角色时状态条维持通用文案 */
test('agent-working 无角色通用文案', () => {
  renderFlow(baseProps({ agentWorking: true }), []);
  expect(screen.queryByText('前端专家 正在查询…')).not.toBeInTheDocument();
});

/** chip 渲染计数查询（容器内 ref-vc-chip 出现次数） */
function containerChipCount(): number {
  return document.querySelectorAll('.ref-vc-chip').length;
}
