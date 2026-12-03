/**
 * PetContextMenu.thirdParty.test.tsx — 第三方菜单项渲染与点击上报测试。
 * 覆盖：无第三方项不渲染「更多」；有第三方项渲染「更多」；
 * label 唯一平铺/重名 owner 子菜单；点击上报 pet:menu-click 负载（owner/label/petId）；
 * 菜单项点击即时关闭；既有项渲染零回退。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { PetContextMenu, type PetMenuItem } from '../PetContextMenu';
import {
  PET_MENU_ACTION_EVENT,
  PET_MENU_CLICK_CHANNEL,
  type PetThirdMenuItem,
  type PetMenuActionDetail,
} from '../petMenuModel';

/** 与 index.tsx 构建一致的既有菜单基线（天气/余额为 disabled 占位） */
const baselineItems: PetMenuItem[] = [
  { id: 'board', label: '用量看板' },
  { id: 'weather', label: '明日天气（即将上线）', disabled: true },
  { id: 'balance', label: '余额查询（即将上线）', disabled: true },
  { id: 'settings', label: '桌宠设置', separatedBefore: true },
];

/** 组件入参构造器 */
const makeProps = (overrides?: {
  items?: PetMenuItem[];
  thirdPartyItems?: PetThirdMenuItem[];
  onSelect?: (id: string) => void;
  onClose?: () => void;
  sleeping?: boolean;
}) => ({
  x: 10,
  y: 10,
  items: overrides?.items ?? baselineItems,
  thirdPartyItems: overrides?.thirdPartyItems ?? [],
  onSelect: overrides?.onSelect ?? jest.fn(),
  onClose: overrides?.onClose ?? jest.fn(),
  petId: 'main',
  sleeping: overrides?.sleeping,
});

describe('PetContextMenu 第三方项渲染', () => {
  it('无第三方项时不渲染「更多」入口', () => {
    render(<PetContextMenu {...makeProps()} />);
    expect(screen.queryByText('更多')).not.toBeInTheDocument();
  });

  it('有第三方项时渲染「更多」入口（默认收起）', () => {
    render(
      <PetContextMenu
        {...makeProps({
          thirdPartyItems: [{ owner: '插件A', label: '翻译' }],
        })}
      />,
    );
    expect(screen.getByText('更多')).toBeInTheDocument();
    expect(screen.queryByText('翻译')).not.toBeInTheDocument();
  });

  it('点击「更多」展开子菜单展示第三方项', () => {
    render(
      <PetContextMenu
        {...makeProps({
          thirdPartyItems: [{ owner: '插件A', label: '翻译' }],
        })}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('更多'));
    });
    expect(screen.getByText('翻译')).toBeInTheDocument();
  });

  it('label 重名时按 owner 展示分组标题', () => {
    render(
      <PetContextMenu
        {...makeProps({
          thirdPartyItems: [
            { owner: '插件A', label: '总结' },
            { owner: '插件B', label: '总结' },
          ],
        })}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('更多'));
    });
    expect(screen.getByText('插件A')).toBeInTheDocument();
    expect(screen.getByText('插件B')).toBeInTheDocument();
    /** owner 行为分组标题（两处「总结」均在各自组内） */
    expect(screen.getAllByText('总结')).toHaveLength(2);
  });

  it('label 全局唯一时平铺展示（不展示 owner 标题）', () => {
    render(
      <PetContextMenu
        {...makeProps({
          thirdPartyItems: [
            { owner: '插件A', label: '翻译' },
            { owner: '插件B', label: '总结' },
          ],
        })}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('更多'));
    });
    expect(screen.getByText('翻译')).toBeInTheDocument();
    expect(screen.getByText('总结')).toBeInTheDocument();
    expect(screen.queryByText('插件A')).not.toBeInTheDocument();
    expect(screen.queryByText('插件B')).not.toBeInTheDocument();
  });
});

describe('PetContextMenu 第三方项点击上报', () => {
  it('点击第三方项上报 pet:menu-click 负载（owner/label/petId）并关闭菜单', () => {
    /** 上报收集器 */
    const reported: unknown[] = [];
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        ipcRenderer: {
          sendMessage: (channel: string, args: unknown[]) => {
            if (channel === PET_MENU_CLICK_CHANNEL) {
              reported.push(args[0]);
            }
          },
        },
      },
    });
    /** 关闭回调 */
    const onClose = jest.fn();
    render(
      <PetContextMenu
        {...makeProps({
          thirdPartyItems: [{ owner: '插件A', label: '翻译' }],
          onClose,
        })}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('更多'));
    });
    act(() => {
      fireEvent.click(screen.getByText('翻译'));
    });
    expect(reported).toEqual([{ owner: '插件A', label: '翻译', petId: 'main' }]);
    expect(onClose).toHaveBeenCalled();
  });

  it('点击内置项不上报 pet:menu-click', () => {
    /** 上报收集器 */
    const reported: unknown[] = [];
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        ipcRenderer: {
          sendMessage: (channel: string, args: unknown[]) => {
            if (channel === PET_MENU_CLICK_CHANNEL) {
              reported.push(args[0]);
            }
          },
        },
      },
    });
    render(<PetContextMenu {...makeProps()} />);
    act(() => {
      fireEvent.click(screen.getByText('查询天气'));
    });
    expect(reported).toHaveLength(0);
  });
});

describe('PetContextMenu 菜单扩展（T8 解除占位 + 新项）', () => {
  it('占位天气/余额渲染为启用态标准文案（不再 disabled）', () => {
    render(<PetContextMenu {...makeProps()} />);
    /** 天气按钮 */
    const weatherBtn = screen.getByText('查询天气').closest('button');
    /** 余额按钮 */
    const balanceBtn = screen.getByText('查看余额').closest('button');
    expect(weatherBtn?.disabled).toBe(false);
    expect(balanceBtn?.disabled).toBe(false);
    expect(screen.queryByText('明日天气（即将上线）')).not.toBeInTheDocument();
  });

  it('扩展区块（待办/睡觉/回原位/宠物管理）渲染且位于 settings 之前', () => {
    render(<PetContextMenu {...makeProps()} />);
    expect(screen.getByText('待办事项')).toBeInTheDocument();
    expect(screen.getByText('睡觉')).toBeInTheDocument();
    expect(screen.getByText('回到原位')).toBeInTheDocument();
    expect(screen.getByText('宠物管理')).toBeInTheDocument();
    /** DOM 顺序：待办在桌宠设置之前 */
    const allButtons = screen.getAllByRole('button');
    /** 各项下标 */
    const todosIdx = allButtons.findIndex((btn) => btn.textContent === '待办事项');
    const settingsIdx = allButtons.findIndex((btn) => btn.textContent === '桌宠设置');
    expect(todosIdx).toBeGreaterThan(-1);
    expect(todosIdx).toBeLessThan(settingsIdx);
  });

  it('sleeping 时睡觉项文案为「起来」', () => {
    render(<PetContextMenu {...makeProps({ sleeping: true })} />);
    expect(screen.getByText('起来')).toBeInTheDocument();
    expect(screen.queryByText('睡觉')).not.toBeInTheDocument();
  });

  it('点击天气项派发 pet-menu:action（action=weather）并回调 onSelect', () => {
    /** 动作事件收集器 */
    const actions: PetMenuActionDetail[] = [];
    window.addEventListener(PET_MENU_ACTION_EVENT, (event) => {
      actions.push((event as CustomEvent<PetMenuActionDetail>).detail);
    });
    /** 选择回调 */
    const onSelect = jest.fn();
    render(<PetContextMenu {...makeProps({ onSelect })} />);
    act(() => {
      fireEvent.click(screen.getByText('查询天气'));
    });
    expect(actions).toEqual([{ action: 'weather', petId: 'main' }]);
    expect(onSelect).toHaveBeenCalledWith('weather');
  });

  it('点击内置项（看板）不派发 pet-menu:action', () => {
    /** 动作事件收集器 */
    const actions: PetMenuActionDetail[] = [];
    window.addEventListener(PET_MENU_ACTION_EVENT, (event) => {
      actions.push((event as CustomEvent<PetMenuActionDetail>).detail);
    });
    render(<PetContextMenu {...makeProps()} />);
    act(() => {
      fireEvent.click(screen.getByText('用量看板'));
    });
    expect(actions).toHaveLength(0);
  });
});

describe('PetContextMenu 既有行为零回退', () => {
  it('内置项点击触发 onSelect 并关闭', () => {
    /** 选择回调 */
    const onSelect = jest.fn();
    /** 关闭回调 */
    const onClose = jest.fn();
    render(<PetContextMenu {...makeProps({ onSelect, onClose })} />);
    act(() => {
      fireEvent.click(screen.getByText('查询天气'));
    });
    expect(onSelect).toHaveBeenCalledWith('weather');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('非占位 disabled 项渲染为禁用且点击无回调', () => {
    /** 选择回调 */
    const onSelect = jest.fn();
    render(
      <PetContextMenu
        {...makeProps({
          items: [{ id: 'voice', label: '语音输入', disabled: true }],
          onSelect,
        })}
      />,
    );
    /** 禁用项按钮 */
    const button = screen.getByText('语音输入').closest('button');
    expect(button?.disabled).toBe(true);
    act(() => {
      fireEvent.click(screen.getByText('语音输入'));
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('Escape 关闭菜单', () => {
    /** 关闭回调 */
    const onClose = jest.fn();
    render(<PetContextMenu {...makeProps({ onClose })} />);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('PetContextMenu 切换皮肤子菜单', () => {
  it('点击「切换皮肤」展开素材包飞出层并回传选中 root', () => {
    /** 素材包选择回调 */
    const onSelectPack = jest.fn();
    render(
      <PetContextMenu
        {...makeProps()}
        items={[
          { id: 'pack', label: '切换皮肤' },
          { id: 'skin', label: '切换为鲸鱼娘' },
          { id: 'quit', label: '退出桌宠' },
        ]}
        packOptions={[
          { root: 'main', label: '默认鲸鱼娘' },
          { root: 'gemini', label: 'gemini' },
        ]}
        activePackRoot="main"
        onSelectPack={onSelectPack}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('切换皮肤'));
    });
    expect(screen.getByText('gemini')).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByText('gemini'));
    });
    expect(onSelectPack).toHaveBeenCalledWith('gemini');
  });

  it('形态切换项仍走普通菜单选择，不被素材包子菜单接管', () => {
    /** 菜单选择回调 */
    const onSelect = jest.fn();
    /** 素材包选择回调 */
    const onSelectPack = jest.fn();
    render(
      <PetContextMenu
        {...makeProps({ onSelect })}
        items={[
          { id: 'pack', label: '切换皮肤' },
          { id: 'skin', label: '切换为精灵球' },
        ]}
        packOptions={[{ root: 'main', label: '默认鲸鱼娘' }]}
        activePackRoot="main"
        onSelectPack={onSelectPack}
      />,
    );
    act(() => {
      fireEvent.click(screen.getByText('切换为精灵球'));
    });
    expect(onSelect).toHaveBeenCalledWith('skin');
    expect(onSelectPack).not.toHaveBeenCalled();
  });
});
