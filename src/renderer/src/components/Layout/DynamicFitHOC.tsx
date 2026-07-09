import React, { ReactNode, useMemo } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { useUserLayoutConfigContext } from '../../providers/Layout/userLayoutConfig';
import { stringReplace } from '../../utils/stringReplace';

type DynamicFitHOCProps = {
  style?: CSSProperties;
  type?: 'div' | 'span';
  children: ReactNode;
  className?: string;
  foldClass?: string;
  unFoldClass?: string;
  onClick?: () => void;
};

export const DynamicFitHOC = ({
  style,
  type = 'div',
  children,
  className,
  foldClass,
  unFoldClass,
  onClick,
}: DynamicFitHOCProps) => {
  const { fold } = useUserLayoutConfigContext();

  const classStr = useMemo(() => {
    const initFoldClassStr = fold ? 'fold-child-card' : 'unfold-child-card';
    return stringReplace(`:name :fold :init`, {
      name: className,
      fold: fold ? foldClass : unFoldClass,
      init: !(foldClass && unFoldClass) ? initFoldClassStr : undefined,
    });
  }, [className, fold, foldClass, unFoldClass]);

  if (type === 'div') {
    return (
      <Wrapper onClick={onClick} className={classStr} style={style}>
        {children}
      </Wrapper>
    );
  }

  return (
    <Label onClick={onClick} className={classStr} style={style}>
      {children}
    </Label>
  );
};

const Wrapper = styled.div``;

const Label = styled.div``;
