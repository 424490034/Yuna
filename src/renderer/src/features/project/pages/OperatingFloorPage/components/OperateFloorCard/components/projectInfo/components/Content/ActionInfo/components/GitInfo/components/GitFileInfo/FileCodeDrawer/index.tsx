import React, { useCallback, useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { FileInfo } from '../../../../../../../../../../../../../../../../../../main/utils/git/gitFileAndMessage';
import { Drawer } from '../../../../../../../../../../../../../../../../components/Drawer';
import { Spinner } from '../../../../../../../../../../../../../../../../components/Spinner';
import { useProjectFileCodeInfo } from '../../../../../../../../../../../../../../apis/git';
import styled from 'styled-components';

type FileCodeDrawerProps = {
  open: boolean;
  onClose: () => void;
  data: FileInfo;
  childPath: string;
};

export const FileCodeDrawer = ({
  open,
  onClose,
  data,
  childPath,
}: FileCodeDrawerProps) => {
  const [{ loading }, refetchCode] = useProjectFileCodeInfo();

  const wrapperRef = useRef<HTMLDivElement>(null);

  const handleGetCode = useCallback(async () => {
    const { data: res } = await refetchCode({
      data: {
        filePath: childPath + `\\${data.name}`,
      },
    });

    if (wrapperRef.current) {
      monaco.editor.create(wrapperRef.current, {
        value: res.file,
        language: data.name.slice(data.name.lastIndexOf('.') + 1),
        theme: 'vs-dark',
        readOnly: true,
        glyphMargin: true, //字形边缘
        wordWrap: 'on', // 开启自动换行
      });
    }
  }, [childPath, data.name, refetchCode]);

  useEffect(() => {
    if (open) {
      handleGetCode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Drawer
      title={childPath + `\\${data.name}`}
      open={open}
      onClose={onClose}
      width="70%"
      destroyOnHidden
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
        }}
      >
        <Wrapper ref={wrapperRef}>
          <Spinner loading={loading} />
        </Wrapper>
      </div>
    </Drawer>
  );
};

const Wrapper = styled.div`
  width: 100%;
  flex: 1;
`;
