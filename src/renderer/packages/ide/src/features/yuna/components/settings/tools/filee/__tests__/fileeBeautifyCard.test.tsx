/**
 * Filee 内容美化卡片测试
 * 覆盖：标题/说明渲染、模型提示（显式/继承/未配置）、开关禁用与切换回调
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { defaultT } from '../../../../../../../../../agent-chat/src/i18n/createTranslate';
import { FileeBeautifyCard } from '../../../../../../../../../agent-chat/src/components/settings/tools/filee/components/FileeBeautifyCard';

/** 渲染卡片 */
function renderCard(overrides: Partial<React.ComponentProps<typeof FileeBeautifyCard>> = {}) {
  return render(
    <FileeBeautifyCard
      enabled={false}
      configured
      modelLabel="gpt-4o-mini"
      inherited={false}
      saving={false}
      t={defaultT}
      onToggle={jest.fn()}
      {...overrides}
    />,
  );
}

describe('FileeBeautifyCard', () => {
  it('渲染卡片标题、说明与开关行', () => {
    const { container } = renderCard();
    expect(container.querySelector('.ref-settings-agent-card-title')).toHaveTextContent('内容美化');
    expect(container.querySelector('.ref-settings-agent-card-desc')).not.toBeNull();
    expect(screen.getByRole('switch')).toBeInTheDocument();
    expect(screen.getByText('当前模型：gpt-4o-mini')).toBeInTheDocument();
  });

  it('未配置模型时开关禁用并提示去配置', () => {
    renderCard({ configured: false, modelLabel: '' });
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByText(/未找到可用模型/)).toBeInTheDocument();
  });

  it('继承模型时提示来源', () => {
    renderCard({ inherited: true });
    expect(screen.getByText(/继承/)).toBeInTheDocument();
  });

  it('保存中禁用开关', () => {
    renderCard({ saving: true });
    expect(screen.getByRole('switch')).toBeDisabled();
  });

  it('点击开关回调目标状态', () => {
    const onToggle = jest.fn();
    renderCard({ onToggle });
    fireEvent.click(screen.getByRole('switch'));
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});
