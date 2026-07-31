import { UploadProps, Upload } from 'antd';
import React, { ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../styles/Color';
import { openSeleteFile } from '../utils/ipcRenderer';

type NormalizedEntry = {
  file: File;
  path: string;
  name: string;
};

type FileDraggerProps = {
  children: ReactNode;
  onDrop?: (data: React.DragEvent<HTMLDivElement>) => void;
  onResolve?: (entries: NormalizedEntry[]) => void;
  resolveMissingPath?: boolean;
  onDragEnter?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
} & UploadProps;

const { Dragger } = Upload;

export const FileDragger = ({
  children,
  onDrop,
  onResolve,
  resolveMissingPath = true,
  style,
  className,
  onDragEnter,
  onDragLeave,
  onDragOver,
  ...rest
}: FileDraggerProps) => {
  const handleDrop: React.DragEventHandler<HTMLDivElement> = async (e) => {
    onDrop?.(e);
    const files = Array.from(e.dataTransfer.files);
    const accept = typeof rest.accept === 'string' ? rest.accept : undefined;
    const extensions = accept
      ? accept
          .split(',')
          .map((x) => x.replace(/^\./, '').trim())
          .filter(Boolean)
      : [];
    const entries: NormalizedEntry[] = [];
    for (const f of files) {
      const pf = window.electron?.utils.onQueryFilePath(f);
      let p = pf || '';
      if (!p && resolveMissingPath) {
        const opts = extensions.length
          ? { filters: [{ name: 'file', extensions }] }
          : undefined;
        p = await openSeleteFile('', opts);
      }
      if (p) {
        entries.push({ file: f, path: p, name: f.name });
      }
    }
    if (entries.length) onResolve?.(entries);
  };

  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        height: '100%',
        width: '100%',
        background: Color.White,
        ...style,
      }}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
    >
      <StyledDragger
        showUploadList={false}
        multiple
        beforeUpload={() => false}
        openFileDialogOnClick={false}
        {...rest}
        directory
        onDrop={handleDrop}
      >
        {children}
      </StyledDragger>
    </div>
  );
};

const StyledDragger = styled(Dragger)`
  &.ant-upload-wrapper {
    flex: 1;
    overflow: auto;
    text-align: left;
    position: relative;
    &::-webkit-scrollbar {
      --scroll: rgb(255 255 255 / 80%);
      --scrollbar-top-btn: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M6.102 16.981c-1.074 0-1.648-1.265-.941-2.073l5.522-6.311a1.75 1.75 0 0 1 2.634 0l5.522 6.311c.707.808.133 2.073-.941 2.073H6.102z' fill='rgb(0 0 0 / 50%)'/%3E%3C/svg%3E");
      --scrollbar-right-btn: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M9 17.898c0 1.074 1.265 1.648 2.073.941l6.311-5.522a1.75 1.75 0 0 0 0-2.634l-6.311-5.522C10.265 4.454 9 5.028 9 6.102v11.796z' fill='rgb(0 0 0 / 50%)'/%3E%3C/svg%3E");
      --scrollbar-bottom-btn: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M6.102 8c-1.074 0-1.648 1.265-.941 2.073l5.522 6.311a1.75 1.75 0 0 0 2.634 0l5.522-6.311c.707-.808.133-2.073-.941-2.073H6.102z' fill='rgb(0 0 0 / 50%)'/%3E%3C/svg%3E");
      --scrollbar-left-btn: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M15 17.898c0 1.074-1.265 1.648-2.073.941l-6.311-5.522a1.75 1.75 0 0 1 0-2.634l6.311-5.522c.808-.707 2.073-.133 2.073.941v11.796z' fill='rgb(0 0 0 / 50%)'/%3E%3C/svg%3E");

      width: 14px;
      height: 14px;
      border-radius: 7px;

      &:vertical {
        &:hover {
          background:
            var(--scrollbar-bottom-btn) 0% calc(100% - 3px) / contain no-repeat,
            var(--scrollbar-top-btn) 0% calc(0% + 3px) / contain no-repeat,
            var(--scroll);
        }
      }
      &:horizontal {
        &:hover {
          background:
            var(--scrollbar-right-btn) calc(100% - 3px) 0% / contain no-repeat,
            var(--scrollbar-left-btn) calc(0% + 3px) 0% / contain no-repeat,
            var(--scroll);
        }
      }

      &-thumb {
        display: none;
        background: rgb(0 0 0 / 50%);
        background-clip: padding-box;
        border: 6px solid transparent;
        border-radius: 14px;

        &:hover {
          border: 4px solid transparent;
        }
      }

      &-button:single-button {
        height: 14px;
      }
    }

    &:hover::-webkit-scrollbar-thumb {
      display: block;
    }
  }

  &.ant-upload-wrapper .ant-upload-drag {
    border-width: 0;
    background-color: transparent;
    cursor: default;
    text-align: left;
  }

  &.ant-upload-wrapper .ant-upload-drag .ant-upload-btn {
    border-radius: 0;
    padding: 0;
    cursor: default;
    display: flex;
  }

  &.ant-upload-wrapper .ant-upload-drag .ant-upload-drag-container {
    vertical-align: top;
    width: 100%;
  }
`;
