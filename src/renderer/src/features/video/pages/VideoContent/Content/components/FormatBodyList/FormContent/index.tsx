import React, { useCallback } from 'react';
import styled from 'styled-components';
import { FormatCard } from './FormatCard';
import {
  UploadVideoAccept,
  UploadVideoType,
} from '../../../../../../../../consts/video';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { useVideoGlobalConfigContext } from '../../../../providers/videoGlobalConfig';
import { FormatEmpty } from './FormatEmpty';
import { FileDragger } from '../../../../../../../../components/FileDragger';
import {
  CreateFormatFormName,
  FormatFormList,
} from '../../CreateFormatModal/consts/form';

type FormContentProps = {
  onOpenModal: (list?: FormatFormList[]) => void;
};

export const FormContent = ({ onOpenModal }: FormContentProps) => {
  const { taskList } = useVideoGlobalConfigContext();

  const { info, error } = useMessage();

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(e.dataTransfer.files);

      const videoList = files.filter((item) => {
        const name = item.name;
        const type = name.slice(name.lastIndexOf('.'));

        const result = UploadVideoType.findIndex((item) => item === type);

        return result >= 0;
      });

      if (files.length !== videoList.length) {
        if (videoList.length === 0) {
          error('未查询到支持转码格式视频');
          return;
        }
        info('转码格式仅支持mp4/mkv/flv/m4a/wav,已自动移除不兼容视频');
      }

      const list: FormatFormList[] = [];

      for (const item of videoList) {
        const path = window.electron?.utils.onQueryFilePath(item);
        if (path) {
          const strIndex = item.name.lastIndexOf('.');
          list.push({
            [CreateFormatFormName.Name]: item.name,
            [CreateFormatFormName.FilePath]: path,
            [CreateFormatFormName.Rename]: item.name.slice(0, strIndex),
          });
        }
      }
      if (list.length > 0) {
        onOpenModal(list);
      }
    },
    [error, info, onOpenModal],
  );

  return (
    <FileDragger accept={UploadVideoAccept} onDrop={handleDrop}>
      {taskList.length >= 1 ? (
        <Wrapper>
          {taskList.map((item, index) => {
            return (
              <FormatCard
                data={item}
                number={index}
                key={item.id + item.status}
              />
            );
          })}
        </Wrapper>
      ) : (
        <FormatEmpty />
      )}
    </FileDragger>
  );
};

const Wrapper = styled.div``;
