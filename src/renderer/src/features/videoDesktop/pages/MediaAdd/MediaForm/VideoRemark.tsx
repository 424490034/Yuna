import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';

type VideoRemarkProps = {
  value?: string;
  onChange?: (str: string) => void;
};

export const VideoRemark = ({ value, onChange }: VideoRemarkProps) => {
  return (
    <Wrapper>
      <textarea
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        id="wallpaperDescribeInput"
        maxLength={150}
        placeholder="添加壁纸描述有助于后期筛选（150个字以内）"
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 500px;
  height: 60px;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 4px;
  margin-top: 18px;
  & > #wallpaperDescribeInput {
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.1);
    outline: none;
    border: none;
    color: ${VideoDesktopColor.TitleColor};
    padding-left: 10px;
    padding-top: 5px;
    resize: none;
  }
`;
