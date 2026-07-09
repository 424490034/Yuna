import React from 'react';
import styled from 'styled-components';
import {
  ProjectFilterKeys,
  TimeSwitchDict,
} from '../../../../../../../components/TimeSwitch';

type StatViewCardProps = {
  timeKey: ProjectFilterKeys;
};

export const StatViewCard = ({ timeKey }: StatViewCardProps) => {
  return (
    <Wrapper>
      <StatWrapper
        style={{
          marginRight: 8,
        }}
      >
        <Title className="wait">{TimeSwitchDict[timeKey]}未完成</Title>
        <SumTotal>58</SumTotal>
      </StatWrapper>
      <StatWrapper>
        <Title>{TimeSwitchDict[timeKey]}已完成</Title>
        <SumTotal>20</SumTotal>
      </StatWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 60px;
  display: flex;
`;

const StatWrapper = styled.div`
  flex: 1;
  border: 1px solid #f0f0f0;
  height: 100%;
  padding: 6px 12px;
  border-radius: 8px;
`;

const Title = styled.div`
  font-size: 12px;
  color: #a5a9aa;
  margin-bottom: 6px;
  &::before {
    content: ' ';
    display: inline-block;
    width: 5px;
    height: 5px;
    background-color: #bddffb;
    margin-right: 6px;
    position: relative;
    top: -2.5px;
  }
  &.wait::before {
    background-color: #3a6df7;
  }
`;

const SumTotal = styled.div`
  line-height: 14px;
  font-size: 14px;
  color: #222526;
  font-weight: bold;
`;
