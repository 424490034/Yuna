import React, { useMemo } from 'react';
import { Aria2ConfigTabKeys } from './consts/tab';
import styled from 'styled-components';
import { BasicConfigForm } from './components/BasicConfigForm';
import { DownloadConfigForm } from './components/DownloadConfigForm';
import { NetworkConfigForm } from './components/NetworkConfigForm';

type Aria2ConfigCardProps = {
  tabKey: Aria2ConfigTabKeys;
};

export const Aria2ConfigCard = ({ tabKey }: Aria2ConfigCardProps) => {
  const Comp = useMemo(() => {
    return {
      [Aria2ConfigTabKeys.BasicConfig]: <BasicConfigForm />,
      [Aria2ConfigTabKeys.DownloadConfig]: <DownloadConfigForm />,
      [Aria2ConfigTabKeys.NetworkConfig]: <NetworkConfigForm />,
    }[tabKey];
  }, [tabKey]);

  return <Wrapper className="brief-card win11Scroll">{Comp}</Wrapper>;
};

const Wrapper = styled.div`
  flex: 1;
  overflow: auto;
  transition: all 0.5s;
  background-color: #ffffff;
  border-radius: 8px;
  margin: 16px;
  padding: 24px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
`;
