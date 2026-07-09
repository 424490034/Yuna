import React, { Key, ReactNode, useMemo } from 'react';
import {
  CSSTransition,
  SwitchTransition as ReactSwitchTransition,
} from 'react-transition-group';
import {
  CSSTransitionBottomClassNames,
  CSSTransitionLeftClassNames,
  CSSTransitionRightClassNames,
  CSSTransitionTopClassNames,
  CSSTransitionOpacityClassNames,
} from '../../consts/globalCssNames';

type SwitchTransitionProps<T> = {
  children: ReactNode | ReactNode[];
  statusKey: T;
  appear?: boolean;
  model?: 'top' | 'left' | 'right' | 'bottom' | 'opacity';
  timeout?: number;
};

export function SwitchTransition<T>({
  children,
  statusKey,
  model = 'left',
  timeout = 200,
  appear = false,
}: SwitchTransitionProps<T>) {
  const classNames = useMemo(() => {
    return {
      top: CSSTransitionTopClassNames,
      left: CSSTransitionLeftClassNames,
      right: CSSTransitionRightClassNames,
      bottom: CSSTransitionBottomClassNames,
      opacity: CSSTransitionOpacityClassNames,
    }[model];
  }, [model]);

  return (
    <ReactSwitchTransition>
      <CSSTransition
        key={statusKey as Key}
        timeout={timeout}
        classNames={classNames}
        unmountOnExit
        appear={appear}
      >
        {children}
      </CSSTransition>
    </ReactSwitchTransition>
  );
}
