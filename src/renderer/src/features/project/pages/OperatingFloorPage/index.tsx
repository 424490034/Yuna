import React from 'react';
import styled from 'styled-components';
import { Navigate } from '../../components/navigate';
import { OperateFloorCard } from './components/OperateFloorCard';
import {
  OperateFloorTabKeys,
  OperateFloorTabOptions,
} from './components/OperateFloorCard/consts/tab';
import BgcImage from '../../../../assets/project/project-bgc.png';
import { useProjectTabConfigContext } from '../../providers/useTabConfig';

export const OperatingFloorPage = () => {
  const { operateFloorTabKey, updateOperateFloorTabKey } =
    useProjectTabConfigContext();

  return (
    <Wrapper>
      <Navigate<OperateFloorTabKeys>
        tabKey={operateFloorTabKey}
        tabs={OperateFloorTabOptions}
        onUpdateTabKey={updateOperateFloorTabKey}
      />
      <ContentWrapper>
        <BackImage src={BgcImage} />
        <BodyWrapper>
          <OperateFloorCard />
        </BodyWrapper>
      </ContentWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  background-color: #f6f8f8;
  display: flex;
  overflow: hidden;
`;

const ContentWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  position: relative;
`;

const BodyWrapper = styled.div`
  flex: 1;
  display: flex;
  overflow: auto;
  position: relative;

  z-index: 5;
`;

const BackImage = styled.img`
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 4;
  width: 100%;
  height: 100%;
`;
