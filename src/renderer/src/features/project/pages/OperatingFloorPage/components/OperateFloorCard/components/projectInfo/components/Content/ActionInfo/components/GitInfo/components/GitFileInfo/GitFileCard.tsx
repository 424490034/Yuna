import React, { useState } from 'react';
import { FileInfo } from '../../../../../../../../../../../../../../../../../main/utils/git/gitFileAndMessage';
import styled from 'styled-components';
import { Col, Row } from 'antd';
import { FontSize } from '../../../../../../../../../../../../../../../styles/FontSize';
import { IconPack } from '../../../../../../../../../../../../../../../components/Icon';
import { FileCodeOne, FolderOpen } from '@icon-park/react';
import { Color } from '../../../../../../../../../../../../../../../styles/Color';
import { FileCodeDrawer } from './FileCodeDrawer';

type GitFileCardProps = {
  data: FileInfo;
  childPath: string;
  onFolderChange: (fileName: string) => void;
};

export const GitFileCard = ({
  data,
  onFolderChange,
  childPath,
}: GitFileCardProps) => {
  const [fileOpen, setFileOpen] = useState(false);

  return (
    <Wrapper>
      <HeaderCol
        span={6}
        style={{
          display: 'flex',
          alignItems: 'center',
          cursor: data.isDirectory ? 'pointer' : '',
        }}
        onClick={() => {
          if (data.isDirectory) {
            onFolderChange(data.name);
          } else {
            setFileOpen(true);
          }
        }}
      >
        <IconPack
          Comp={data.isDirectory ? FolderOpen : FileCodeOne}
          theme="filled"
          size="12"
          color={Color.Folder}
          style={{
            marginRight: 8,
          }}
        />
        {data.name}
      </HeaderCol>
      <HeaderCol span={12}>
        {data.commitMessage ? `${data.commitUser}-${data.commitMessage}` : ''}
      </HeaderCol>
      <HeaderCol span={6}>{data.commitTime || '-'}</HeaderCol>
      <FileCodeDrawer
        open={fileOpen}
        onClose={() => {
          setFileOpen(false);
        }}
        data={data}
        childPath={childPath}
      />
    </Wrapper>
  );
};

const Wrapper = styled(Row)`
  min-height: 42px;
  border: 1px solid #f0f0f0;

  &:hover {
    background-color: #e9f3fc;
    background-clip: padding-box;
    border: 1px solid #9dc7f1;
  }
`;

const HeaderCol = styled(Col)`
  padding: 10px 16px;
  color: #666;
  font-size: ${FontSize.Medium};
`;
