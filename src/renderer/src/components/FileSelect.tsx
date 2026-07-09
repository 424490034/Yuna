import React, { ReactNode } from 'react';
import { openSeleteFile } from '../utils/ipcRenderer';
import styled, { CSSProperties } from 'styled-components';

type FileSelectProps = {
  accept?: string;
  children: ReactNode;
  disabled?: boolean;
  onChange?: (path: string) => void;
  style?: CSSProperties;
};

export const FileSelect = ({
  children,
  disabled,
  accept,
  onChange,
  style = {},
}: FileSelectProps) => {
  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openSeleteFile('', {
      filters: [{ name: 'video', extensions: accept?.split(',') }],
    });
    if (newPath) {
      onChange?.(newPath);
    }
  };

  return (
    <Wrapper style={style} onClick={disabled ? undefined : handleChoosePath}>
      {children}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: inline-block;
`;
