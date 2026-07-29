import React, { type JSX } from 'react';
import { CSSTransition, SwitchTransition } from 'react-transition-group';

type MenuSwitchTransitionProps<T, R> = {
  menuKey: T;
  Comp: () => JSX.Element;
} & R;

export const MenuSwitchTransition = function <T, R = object>({
  menuKey,
  Comp,
}: MenuSwitchTransitionProps<T, R>) {
  return (
    <SwitchTransition>
      <CSSTransition
        key={menuKey as string}
        timeout={200}
        classNames={{
          enter: 'global-fade-enter',
          enterActive: 'global-fade-enter-active',
          enterDone: 'global-fade-enter-done',
          exit: 'global-fade-exit',
          exitActive: 'global-fade-exit-active',
          exitDone: 'global-fade-exit-done',
        }}
        unmountOnExit
        appear={false}
      >
        <Comp />
      </CSSTransition>
    </SwitchTransition>
  );
};
