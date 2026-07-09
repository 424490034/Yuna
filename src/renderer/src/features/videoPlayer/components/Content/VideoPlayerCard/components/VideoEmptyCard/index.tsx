import { Button } from 'antd';
import React from 'react';
import styled from 'styled-components';

export const VideoEmptyCard = () => {
  return (
    <Wrapper>
      <BtnWrapper>
        <Button type="primary" ghost>
          视频文件
        </Button>
        <Button type="primary" ghost>
          视频文件夹
        </Button>
      </BtnWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const BtnWrapper = styled.div`
  width: 200px;
`;
