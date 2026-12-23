/**
 * 轮次动作工具条组件测：动作清单渲染、禁用态透传与点击回调。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { TurnActionsBar } from '../../../../../../../agent-chat/src/components/panel/TurnActionsBar';
import type { TurnActionMenuItem } from '../../../../../../../agent-chat/src/utils/turnActionsCore';

/** 构造动作项 */
function item(id: TurnActionMenuItem['id'], enabled: boolean, label: string): TurnActionMenuItem {
  return { id, enabled, label };
}

describe('TurnActionsBar', () => {
  it('渲染全部动作并透传禁用态', () => {
    render(
      <TurnActionsBar
        ariaLabel="消息操作"
        items={[
          item('copy', true, '复制'),
          item('edit', false, '编辑重发'),
          item('retry', true, '重试本轮'),
          item('rewind', false, '回到此处'),
          item('fork', false, '从此分叉'),
        ]}
        onRun={jest.fn()}
      />
    );

    expect(screen.getByRole('toolbar', { name: '消息操作' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '编辑重发' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '回到此处' })).toBeDisabled();
  });

  it('点击可用动作触发回调，禁用动作不触发', () => {
    const onRun = jest.fn();
    render(
      <TurnActionsBar
        ariaLabel="消息操作"
        items={[item('copy', true, '复制'), item('rewind', false, '回到此处')]}
        onRun={onRun}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    fireEvent.click(screen.getByRole('button', { name: '回到此处' }));

    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onRun).toHaveBeenCalledWith('copy');
  });

  it('无动作时不渲染空工具条', () => {
    const { container } = render(
      <TurnActionsBar ariaLabel="消息操作" items={[]} onRun={jest.fn()} />
    );
    expect(container.querySelector('.ref-turn-actions')).toBeNull();
  });

  it('仅追加消息级动作时仍渲染操作栏，并支持激活常显', () => {
    const { container } = render(
      <TurnActionsBar
        ariaLabel="消息操作"
        items={[]}
        onRun={jest.fn()}
        active
        extraActions={<button type="button" aria-label="朗读这条回复" />}
      />
    );

    const bar = container.querySelector('.ref-turn-actions');
    expect(bar).not.toBeNull();
    expect(bar?.className).toContain('is-active');
    expect(screen.getByRole('button', { name: '朗读这条回复' })).toBeInTheDocument();
  });
});
