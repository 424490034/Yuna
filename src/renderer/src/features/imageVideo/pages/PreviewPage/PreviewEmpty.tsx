import React from 'react';
import styled from 'styled-components';
import { Empty } from '../../../../components/Empty';
import { Color } from '../../../../styles/Color';
import { openFileDialog } from '../../../../utils/ipcRenderer';
import { useImageVideoTabConfigContext } from '../../providers/useImageVideoTabConfig';

export const PreviewEmpty = () => {
  const { onReadAddress } = useImageVideoTabConfigContext();
  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openFileDialog('');

    if (newPath) {
      onReadAddress(newPath);
    }
  };

  return (
    <Wrapper>
      <EmptyWrapper onClick={handleChoosePath}>
        <Empty title="点我选择图片和视频进行预览^v^" color={Color.White} />
      </EmptyWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
`;

const EmptyWrapper = styled.div`
  cursor: pointer;
`;
