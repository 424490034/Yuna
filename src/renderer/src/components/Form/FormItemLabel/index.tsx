import React, { CSSProperties } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontWeight } from '../../../styles/FontWeight';
import { FontSize } from '../../../styles/FontSize';
import { TextLabel } from './TextLabel';

interface FormItemLabelProps {
  text: string;
  isRequired?: boolean;
  icon?: React.ReactElement<any>;
  style?: CSSProperties;
  labelAlign?: 'left' | 'right';
  className?: string;
  isNoSplitText?: boolean;
}

const Wrapper = styled.div`
  min-width: 80px;
  font-style: normal;
  font-weight: ${FontWeight.Regular};
  font-size: ${FontSize.Medium};
  line-height: 18px;
  color: #4c5564;
  margin-right: 6px;
  display: flex;
`;
const RequiredSpanStyle = styled.span`
  display: inline-block;
  margin-right: 4px;
  color: #ff4d4f;
  font-size: ${FontSize.Medium};
  font-family: SimSun, sans-serif;
  line-height: 1;
`;

const IconWrapper = styled.span`
  font-size: ${FontSize.Large};
  color: ${Color.Primary};
  margin-right: 10px;
`;

export const FormItemLabel = ({
  text,
  isRequired,
  icon,
  labelAlign,
  className,
  style = {},
  isNoSplitText,
}: FormItemLabelProps) => {
  return (
    <Wrapper
      className={className}
      style={{
        ...style,
        justifyContent: labelAlign === 'right' ? 'flex-end' : 'flex-start',
      }}
    >
      {icon && <IconWrapper>{icon}</IconWrapper>}
      {isRequired && <RequiredSpanStyle>*</RequiredSpanStyle>}
      <TextLabel text={text} isNoSplitText={isNoSplitText} />
    </Wrapper>
  );
};
