import React from 'react';
import styled from 'styled-components';
import {
  TimeSwitch,
  TimeSwitchDict,
} from '../../../../../../components/TimeSwitch';
import { LocalImage } from '../../../../../../../../components/localImage';
import { ProjectFilterKeys } from '../../../../../../../../../../main/utils/nodeServer/types';
import { useBasicsStatConfigContext } from '../../../../../../providers/useBasicsStatConfig';
import { Spinner } from '../../../../../../../../components/Spinner';

export const OverviewCard = () => {
  const { statType, basicsStat, statLoading, onReFetchBasicsStat } =
    useBasicsStatConfigContext();

  const updateStatType = (type: ProjectFilterKeys) => {
    onReFetchBasicsStat(type);
  };

  return (
    <Spinner loading={statLoading}>
      <Wrapper>
        <TitleWrapper>
          <Title>综合看板</Title>
          <TimeSwitch timeKey={statType} onSelect={updateStatType} />
        </TitleWrapper>
        <ContentWrapper>
          <SumModuleWrapper>
            <ImageWrapper>
              <LocalImage name="manage" width={40} height={40} />
            </ImageWrapper>
            <SumTitle>项目总数</SumTitle>
            <SumTotal>{basicsStat.total}</SumTotal>
          </SumModuleWrapper>
          <SumModuleWrapper>
            <ImageWrapper>
              <LocalImage name="serve" width={40} height={40} />
            </ImageWrapper>
            <SumTitle>{TimeSwitchDict[statType]}增加项目</SumTitle>
            <SumTotal>{basicsStat.createTotal}</SumTotal>
          </SumModuleWrapper>
          <SumModuleWrapper>
            <ImageWrapper>
              <LocalImage name="develop" width={40} height={40} />
            </ImageWrapper>
            <SumTitle>{TimeSwitchDict[statType]}待办事项</SumTitle>
            <SumTotal>{basicsStat.waitTotal}</SumTotal>
          </SumModuleWrapper>
          <SumModuleWrapper>
            <ImageWrapper>
              <LocalImage name="module" width={40} height={40} />
            </ImageWrapper>
            <SumTitle>项目活跃度</SumTitle>
            <SumTotal>{basicsStat.livenessTotal}%</SumTotal>
          </SumModuleWrapper>
        </ContentWrapper>
      </Wrapper>
    </Spinner>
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
  margin: 40px 0;
  display: flex;
`;

const SumModuleWrapper = styled.div`
  flex: 1;
  height: 96px;
  text-align: center;
`;

const ImageWrapper = styled.div`
  width: 100%;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 6px;
`;

const SumTitle = styled.div`
  font-size: 12px;
  color: #a5a9aa;
  margin-bottom: 6px;
`;

const SumTotal = styled.div`
  line-height: 20px;
  font-size: 14px;
  color: #222526;
  font-weight: bold;
`;
