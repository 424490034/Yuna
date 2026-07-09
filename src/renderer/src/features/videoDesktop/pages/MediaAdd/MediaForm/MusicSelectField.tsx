import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { openSeleteFile } from '../../../../../utils/ipcRenderer';

type MusicSelectFieldProps = {
  value?: string;
  onChange?: (str: string) => void;
};

export const MusicSelectField = ({
  value,
  onChange,
}: MusicSelectFieldProps) => {
  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openSeleteFile(value || '', {
      filters: [
        {
          name: 'Musics',
          extensions: ['mp3', 'flac', 'wmv', 'm4a'],
        },
      ],
    });
    handleFormChange(newPath);
  };
  // 设置表单值
  const handleFormChange = (data: string) => {
    onChange?.(data);
  };

  return (
    <Wrapper>
      <Icon
        style={{
          background: value ? '#52c41a' : '#fe2851',
        }}
      />
      <NameInput
        onClick={handleChoosePath}
        readOnly
        value={value}
        placeholder="请选择音乐文件"
      />
      <WritingLimitWrapper onClick={handleChoosePath}>
        选择音乐文件
      </WritingLimitWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  height: 25px;
  width: 500px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
  margin-bottom: 20px;
  position: relative;
  cursor: pointer;
`;

const Icon = styled.i`
  float: left;
  margin-top: 9px;
  margin-right: 10px;
  width: 6px;
  height: 6px;
  border-radius: 6px;
  background: #fe2851;
  transition: all 0.5s;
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
  cursor: pointer;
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
