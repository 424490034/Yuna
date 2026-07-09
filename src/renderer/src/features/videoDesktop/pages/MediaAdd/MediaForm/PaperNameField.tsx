import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';

type PaperNameFieldProps = {
  value?: string;
  onChange?: (str: string) => void;
  max?: number;
};

export const PaperNameField = ({
  value,
  onChange,
  max = 32,
}: PaperNameFieldProps) => {
  return (
    <PaperNameWrapper>
      <Icon
        style={{
          background: value ? '#52c41a' : '#fe2851',
        }}
      />
      <NameInput
        value={value}
        max={max}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder="请输入乐享壁纸名称"
      />
      <WritingLimitWrapper>
        （还可输入{max - (value?.length || 0)}个字）
      </WritingLimitWrapper>
    </PaperNameWrapper>
  );
};

const PaperNameWrapper = styled.div`
  height: 25px;
  width: 500px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
  margin-bottom: 20px;
  position: relative;
`;

const Icon = styled.i`
  float: left;
  margin-top: 9px;
  margin-right: 10px;
  width: 6px;
  height: 6px;
  border-radius: 6px;
  background: #fe2851;
  visibility: visible;
`;

const NameInput = styled.input`
  float: left;
  border: none;
  outline: none;
  width: 360px;
  height: 24px;
  color: ${VideoDesktopColor.TitleColor};
  background: #151c2d;
`;

const WritingLimitWrapper = styled.div`
  position: absolute;
  width: 126px;
  height: 24px;
  right: 0;
  bottom: 0;
  line-height: 26px;
  opacity: 0.4;
  font-family: ArialMT;
  font-size: 12px;
  color: ${VideoDesktopColor.TitleColor};
  text-align: center;
`;
