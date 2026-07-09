import React from 'react';
import styled from 'styled-components';
import { TerminalCard } from '../../../../../../../../components/Terminal';

export const TerminalBoard = () => {
  return (
    <Wrapper>
      <TerminalCard wnappKey="project" />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  display: flex;
  background: #1f1f1f;
`;
