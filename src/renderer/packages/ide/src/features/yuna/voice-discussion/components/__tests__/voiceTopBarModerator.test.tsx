/**
 * VoiceTopBar 主持人按钮测试（Task 3.1）：两态 title/高亮、点击回调、位置在字幕按钮左侧。
 * I18nProvider 包裹（组件内部 useI18n 消费中文文案）。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { VoiceTopBar } from '../../../../../../../agent-chat/src/voice-discussion/components/VoiceTopBar';

/** 顶栏基础入参（除主持人相关外全部 jest.fn 占位） */
function baseProps(overrides: Partial<Parameters<typeof VoiceTopBar>[0]> = {}): Parameters<typeof VoiceTopBar>[0] {
  return {
    elapsedSec: 42,
    subtitleOn: true,
    onToggleSubtitle: jest.fn(),
    onToggleDepthMenu: jest.fn(),
    onMinimize: jest.fn(),
    onClose: jest.fn(),
    moderatorOn: false,
    onToggleModerator: jest.fn(),
    interruptOn: true,
    onToggleInterrupt: jest.fn(),
    ...overrides,
  };
}

/** 渲染顶栏（I18nProvider 包裹，支持 rerender 切换两态） */
function renderBar(props: Parameters<typeof VoiceTopBar>[0]) {
  return render(
    <I18nProvider>
      <VoiceTopBar {...props} />
    </I18nProvider>,
  );
}

/** 主持人按钮两态 title 与高亮 */
test('主持人按钮两态 title', () => {
  const { rerender } = renderBar(baseProps({ moderatorOn: false }));
  const off = screen.getByTitle('主持人模式（点击开启）');
  expect(off).toBeInTheDocument();
  expect(off.className).not.toContain('is-on');
  rerender(
    <I18nProvider>
      <VoiceTopBar {...baseProps({ moderatorOn: true })} />
    </I18nProvider>,
  );
  const on = screen.getByTitle('主持人模式（开启中）');
  expect(on).toBeInTheDocument();
  expect(on.className).toContain('is-on');
});

/** 点击触发 onToggleModerator */
test('点击触发 onToggleModerator', () => {
  const onToggle = jest.fn();
  renderBar(baseProps({ moderatorOn: false, onToggleModerator: onToggle }));
  fireEvent.click(screen.getByTitle('主持人模式（点击开启）'));
  expect(onToggle).toHaveBeenCalledTimes(1);
});

/** 主持人按钮在字幕按钮左侧 */
test('主持人按钮在字幕按钮左侧', () => {
  const { container } = renderBar(baseProps({ moderatorOn: false }));
  const actions = container.querySelector('.ref-vc-topbar-actions');
  const children = Array.from(actions?.children ?? []);
  const modIdx = children.findIndex((el) => el.getAttribute('title') === '主持人模式（点击开启）');
  const subIdx = children.findIndex((el) => el.getAttribute('title') === '关闭字幕');
  expect(modIdx).toBeGreaterThanOrEqual(0);
  expect(subIdx).toBe(modIdx + 1);
});

/** 主持人模式关闭时不展示发言即打断按钮 */
test('主持人关闭时不展示发言即打断按钮', () => {
  renderBar(baseProps({ moderatorOn: false }));
  expect(screen.queryByTitle('发言即打断（已开启）')).not.toBeInTheDocument();
});

/** 主持人模式开启时在主持人按钮右侧展示发言即打断按钮，默认开启且可切换 */
test('发言即打断按钮位于主持人右侧并触发切换', () => {
  const onToggleInterrupt = jest.fn();
  const { container, rerender } = renderBar(
    baseProps({ moderatorOn: true, interruptOn: true, onToggleInterrupt }),
  );
  const actions = container.querySelector('.ref-vc-topbar-actions');
  const children = Array.from(actions?.children ?? []);
  const modIdx = children.findIndex((el) => el.getAttribute('title') === '主持人模式（开启中）');
  const intIdx = children.findIndex((el) => el.getAttribute('title') === '发言即打断（已开启）');
  const subIdx = children.findIndex((el) => el.getAttribute('title') === '关闭字幕');
  expect(intIdx).toBe(modIdx + 1);
  expect(subIdx).toBe(intIdx + 1);
  const btn = screen.getByTitle('发言即打断（已开启）');
  expect(btn.className).toContain('is-on');
  fireEvent.click(btn);
  expect(onToggleInterrupt).toHaveBeenCalledTimes(1);
  // info 关闭态：title 切换且不再高亮
  rerender(
    <I18nProvider>
      <VoiceTopBar {...baseProps({ moderatorOn: true, interruptOn: false })} />
    </I18nProvider>,
  );
  const off = screen.getByTitle('发言即打断（已关闭）');
  expect(off.className).not.toContain('is-on');
});

/** 切换进行中时按钮禁用并标记 aria-busy */
test('发言即打断切换进行中禁用按钮', () => {
  renderBar(baseProps({ moderatorOn: true, interruptPending: true }));
  const btn = screen.getByTitle('发言即打断（已开启）');
  expect(btn).toBeDisabled();
  expect(btn).toHaveAttribute('aria-busy', 'true');
});
