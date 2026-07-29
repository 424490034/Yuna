// info 菜单切换动画组件
// info 复用通用 SwitchTransition，保持对外 API 不变
import React, { type JSX } from 'react';
import { SwitchTransition } from '../SwitchTransition';

// info MenuSwitchTransition 组件 Props
type MenuSwitchTransitionProps<T, R> = {
  // info 当前菜单唯一标识，变化触发切换
  menuKey: T;
  // info 待渲染的组件工厂
  Comp: () => JSX.Element;
} & R;

// info 菜单切换动画组件
// info menuKey 变化时触发淡入淡出切换
export const MenuSwitchTransition = function <T, R = object>({
  menuKey,
  Comp,
}: MenuSwitchTransitionProps<T, R>) {
  return (
    <SwitchTransition statusKey={menuKey} model="opacity" timeout={200}>
      <Comp />
    </SwitchTransition>
  );
};
