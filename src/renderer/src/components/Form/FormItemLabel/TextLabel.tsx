import React from 'react';
import styled from 'styled-components';

interface TextLabelProps {
  text: string;
  isNoSplitText?: boolean;
}

const TextWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

export const TextLabel = ({ text, isNoSplitText }: TextLabelProps) => {
  if (isNoSplitText) {
    return <>{text}</>;
  }

  if (text.length === 2) {
    return (
      <TextWrapper>
        <span>{text[0]}</span>
        <span>{text[1]}</span>
      </TextWrapper>
    );
  }
  return <>{text}</>;
};
