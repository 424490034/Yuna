import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';

export const FormatEmpty = () => {
  return (
    <Wrapper>
      <div>请将文件拖拽到此处</div>
      <div
        style={{
          marginTop: 8,
        }}
      >
        目前仅支持mp4/mkv/flv转码,不足之处,敬请谅解
      </div>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: ${Color.WhiteTextColor};
  flex-direction: column;
`;
