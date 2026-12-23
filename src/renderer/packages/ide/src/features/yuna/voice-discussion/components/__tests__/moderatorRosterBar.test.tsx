/**
 * 主持人角色状态条渲染测试：主持人 + 本轮专家、状态文案与状态类名。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import type { ModeratorParticipant } from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { ModeratorRosterBar } from '../../../../../../../agent-chat/src/voice-discussion/components/ModeratorRosterBar';

/** 渲染状态条并包 I18nProvider */
function renderBar(participants: ModeratorParticipant[]) {
  return render(
    <I18nProvider>
      <ModeratorRosterBar participants={participants} />
    </I18nProvider>,
  );
}

/** 主持人分析中 + 专家思考中同时可见 */
test('渲染主持人分析中与专家思考中', () => {
  renderBar([
    { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'analyzing' },
    { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
  ]);
  expect(screen.getByText('主持人')).toBeInTheDocument();
  expect(screen.getByText('分析中')).toBeInTheDocument();
  expect(screen.getByText('前端专家')).toBeInTheDocument();
  expect(screen.getByText('思考中')).toBeInTheDocument();
  expect(document.querySelectorAll('.ref-vc-moderator-person')).toHaveLength(2);
});

/** 状态类名用于脉冲/高亮/置灰 */
test('状态类名与主持人标识正确', () => {
  renderBar([
    { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'done' },
    { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'speaking' },
  ]);
  const people = [...document.querySelectorAll('.ref-vc-moderator-person')];
  expect(people[0].className).toContain('ref-vc-moderator-person--done');
  expect(people[0].className).toContain('is-host');
  expect(people[1].className).toContain('ref-vc-moderator-person--speaking');
  expect(screen.getByText('发言中')).toBeInTheDocument();
});

/** 空列表不渲染状态条 */
test('空列表不渲染状态条', () => {
  const { container } = renderBar([]);
  expect(container.querySelector('.ref-vc-moderator-roster')).toBeNull();
});
