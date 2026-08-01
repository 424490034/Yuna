// info Composer 控件脚手架组件
// info 提供 Composer 工具栏、下方控件、工具菜单等共享布局组件
// info 基于 Cherry Studio ComposerControlScaffolding.tsx 迁移适配

import React, { useRef } from 'react';
import type { ReactNode } from 'react';

import { ComposerActiveToolControls, ComposerToolMenu } from '../../ComposerToolRuntime';
import type { QuickPanelInputAdapter } from '../../quickPanel/types';

// info 统一面板控制接口
interface ComposerUnifiedPanelControl {
  // info 面板是否可用
  available: boolean;
  // info 打开面板
  open: () => void;
}

// info 简易 class 名拼接工具
const cn = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter(Boolean).join(' ');

// info 溢出图标模式 Hook（简化版）
// info 当前项目暂不支持溢出检测，始终返回非图标模式
const useOverflowIconOnly = () => {
  return { iconOnly: false, containerRef: useRef<HTMLDivElement | null>(null) };
};

// info Composer 工具栏容器 class
export const COMPOSER_TOOLBAR_CLASS = 'flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden';

// info Composer 选择器按钮 class
export const COMPOSER_SELECTOR_BUTTON_CLASS = 'h-7 shrink-0 gap-1.5 rounded-full px-2 text-xs';

// info Composer 下方选择器按钮 class
export const COMPOSER_BELOW_SELECTOR_BUTTON_CLASS =
  'h-8 shrink-0 gap-1.5 rounded-lg border border-transparent bg-transparent px-2.5 text-xs font-medium shadow-none';

// info Composer 发送附件按钮 class
export const COMPOSER_SEND_ACCESSORY_BUTTON_CLASS =
  'size-7.5 shrink-0 rounded-full';

// info Composer 仅图标选择器按钮 class
export const COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS = 'w-8 justify-center px-0';

// info Composer 仅图标标签 class（屏幕阅读器可见）
export const COMPOSER_ICON_ONLY_LABEL_CLASS = 'sr-only';

// info 渲染上下文控件类型
type RenderContextControls = (args: { side: 'top' | 'bottom'; iconOnly: boolean }) => ReactNode;

// info 活跃工具控件 + 共享"+"菜单，位于 Composer 左侧
export const ComposerToolMenuControls = ({
  inputAdapter,
  unifiedPanelControl,
  showToolMenu = true,
}: {
  // info 输入适配器
  inputAdapter?: QuickPanelInputAdapter;
  // info 统一面板控制
  unifiedPanelControl?: ComposerUnifiedPanelControl;
  // info 是否显示工具菜单
  showToolMenu?: boolean;
}) => {
  return (
    <>
      <ComposerActiveToolControls inputAdapter={inputAdapter} />
      {showToolMenu ? <ComposerToolMenu inputAdapter={inputAdapter} unifiedPanelControl={unifiedPanelControl} /> : null}
    </>
  );
};

// info 工具栏（顶部）布局：变体专属上下文控件 + 共享工具菜单
export const ComposerToolbarControls = ({
  inputAdapter,
  renderContextControls,
  unifiedPanelControl,
  toolMenuPlacement = 'afterContext',
  leading,
  showToolMenu = true,
}: {
  // info 输入适配器
  inputAdapter?: QuickPanelInputAdapter;
  // info 渲染上下文控件
  renderContextControls: RenderContextControls;
  // info 统一面板控制
  unifiedPanelControl?: ComposerUnifiedPanelControl;
  // info 工具菜单位置
  toolMenuPlacement?: 'beforeContext' | 'afterContext';
  // info 前置内容
  leading?: ReactNode;
  // info 是否显示工具菜单
  showToolMenu?: boolean;
}) => {
  const { iconOnly, containerRef: toolbarRef } = useOverflowIconOnly();
  const contextControls = renderContextControls({ side: 'top', iconOnly });

  if (toolMenuPlacement === 'beforeContext') {
    return (
      <div ref={toolbarRef} className={cn(COMPOSER_TOOLBAR_CLASS, 'w-full')}>
        {leading}
        <ComposerToolMenuControls
          inputAdapter={inputAdapter}
          unifiedPanelControl={unifiedPanelControl}
          showToolMenu={showToolMenu}
        />
        {contextControls}
      </div>
    );
  }

  return (
    <div ref={toolbarRef} className={cn(COMPOSER_TOOLBAR_CLASS, 'w-full')}>
      {leading}
      {contextControls}
      <ComposerToolMenuControls
        inputAdapter={inputAdapter}
        unifiedPanelControl={unifiedPanelControl}
        showToolMenu={showToolMenu}
      />
    </div>
  );
};

// info 下方（底部）布局：变体上下文控件 + 可选尾部插槽
export const ComposerBelowControls = ({
  renderContextControls,
  trailing,
}: {
  // info 渲染上下文控件
  renderContextControls: RenderContextControls;
  // info 尾部渲染函数
  trailing?: (args: { iconOnly: boolean }) => ReactNode;
}) => {
  const { iconOnly, containerRef: toolbarRef } = useOverflowIconOnly();

  return (
    <div ref={toolbarRef} className={cn(COMPOSER_TOOLBAR_CLASS, 'w-full')}>
      {renderContextControls({ side: 'bottom', iconOnly })}
      {trailing ? <div className="ml-auto flex shrink-0">{trailing({ iconOnly })}</div> : null}
    </div>
  );
};