import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../styles/Color';
import { useSystemInfoConfigContext } from '../../../../../../../providers/systemInfo';

export const FormatFooter = () => {
  const { cpuInfo, gpuInfo, memoryInfo } = useSystemInfoConfigContext();
  return (
    <Wrapper>
      <ActionWrapper />
      <ConfigWrapper>
        <span>处理器型号: {cpuInfo && `${cpuInfo || '-'}`}</span>
        <span>内存容量: {memoryInfo && `${memoryInfo || '-'}GB`}</span>
        <span>显卡型号: {gpuInfo && `${gpuInfo || '-'} `}</span>
      </ConfigWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  border-top: 1px dashed ${Color.WhiteBorderColor};
  height: 100px;
  display: flex;
  flex-direction: column;
`;

const ActionWrapper = styled.div`
  flex: 1;
`;

const ConfigWrapper = styled.div`
  font-size: 12px;
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
`;
