import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { NavigateLite } from './components/NavigateLite';
import { Aria2ConfigCard } from './components/Aria2ConfigCard';
import {
  Aria2ConfigTabKeys,
  Aria2ConfigTabOptions,
} from './components/Aria2ConfigCard/consts/tab';
import BgcImage from '../../../../assets/project/project-bgc.png';

export const OperatingFloorPage = () => {
  const [configTabKey, setConfigTabKey] = useState<Aria2ConfigTabKeys>(
    Aria2ConfigTabKeys.BasicConfig,
  );

  const updateConfigTabKey = useCallback((tabKey: Aria2ConfigTabKeys) => {
    setConfigTabKey(tabKey);
  }, []);

  return (
    <Wrapper>
      <NavigateLite<Aria2ConfigTabKeys>
        tabKey={configTabKey}
        tabs={Aria2ConfigTabOptions}
        onUpdateTabKey={updateConfigTabKey}
      />
      <ContentWrapper>
        <BackImage src={BgcImage} />
        <BodyWrapper>
          <Aria2ConfigCard tabKey={configTabKey} />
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
