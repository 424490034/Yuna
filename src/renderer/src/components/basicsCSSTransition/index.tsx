import React, { ReactNode, useMemo } from 'react';
import { CSSTransition } from 'react-transition-group';
import {
  CSSTransitionBottomClassNames,
  CSSTransitionLeftClassNames,
  CSSTransitionRightClassNames,
  CSSTransitionTopClassNames,
} from '../../consts/globalCssNames';

type BasicsCSSTransitionProps = {
  show: boolean;
  children: ReactNode;
  unmountOnExit?: boolean;
  appear?: boolean;
  model?: 'top' | 'left' | 'right' | 'bottom';
  timeout?: number;
};

export const BasicsCSSTransition = ({
  show,
  children,
  unmountOnExit = true,
  appear = false,
  model = 'left',
  timeout = 200,
}: BasicsCSSTransitionProps) => {
  const classNames = useMemo(() => {
    return {
      top: CSSTransitionTopClassNames,
      left: CSSTransitionLeftClassNames,
      right: CSSTransitionRightClassNames,
      bottom: CSSTransitionBottomClassNames,
    }[model];
  }, [model]);

  return (
    <CSSTransition
      in={show}
      timeout={timeout}
      classNames={classNames}
      unmountOnExit={unmountOnExit}
      appear={appear}
    >
      {children}
    </CSSTransition>
  );
};
