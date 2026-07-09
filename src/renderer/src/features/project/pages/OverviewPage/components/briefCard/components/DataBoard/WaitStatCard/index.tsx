import React, { useState } from 'react';
import styled from 'styled-components';
import {
  ProjectFilterKeys,
  TimeSwitch,
} from '../../../../../../../components/TimeSwitch';
import { StatViewCard } from './StatViewCard';
import { StatEcharts } from './StatEcharts';

export const WaitStatCard = () => {
  const [timeKey, setTimeKey] = useState<ProjectFilterKeys>(
    ProjectFilterKeys.Week
  );
  return (
    <Wrapper>
      <TitleWrapper>
        <Title>近期待办统计</Title>
        <TimeSwitch
          hiddenKeys={[ProjectFilterKeys.All]}
          timeKey={timeKey}
          onSelect={setTimeKey}
        />
      </TitleWrapper>
      <ContentWrapper>
        <StatViewCard timeKey={timeKey} />
        <StatEcharts timeKey={timeKey} />
      </ContentWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div``;

const TitleWrapper = styled.div`
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const Title = styled.div`
  color: #192022;
  font-size: 16px;
  font-weight: 600;
`;

const ContentWrapper = styled.div`
  min-height: 150px;
  padding: 40px 0;
`;
