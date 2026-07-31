import React, { useCallback } from 'react';
import styled from 'styled-components';
import { FormatCard } from './FormatCard';
import { Empty } from '../../../../../../../../components/Empty';
import { FileDragger } from '../../../../../../../../components/FileDragger';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import {
  UploadVideoAccept,
  UploadVideoType,
} from '../../../../../../../../consts/video';
import { CreateAssembleFormItem } from '../../CreateAssembleModal';
import { ComposeTask } from '../../../../../../../../../../main/utils/nodeServer/types/video/compose';
import { Spinner } from '../../../../../../../../components/Spinner';

type FormContentProps = {
  onOpenModal: (list?: Partial<CreateAssembleFormItem>[]) => void;
  list: ComposeTask[];
  loading: boolean;
  onRefresh: () => void;
};

export const FormContent = ({
  onOpenModal,
  list,
  loading,
  onRefresh,
}: FormContentProps) => {
  const newList = list.slice();
  const { info, error } = useMessage();

  const handleResolve = useCallback(
    (entries: { file: File; path: string; name: string }[]) => {
      const videoList = entries.filter((e) => {
        const type = e.name.slice(e.name.lastIndexOf('.'));
        const result = UploadVideoType.findIndex((t) => t === type);
        return result >= 0;
      });
      if (entries.length !== videoList.length) {
        if (videoList.length === 0) {
          error('未查询到支持格式的视频');
          return;
        }
        info('仅支持mp4/mkv/flv，已自动移除不兼容文件');
      }
      const initList = videoList.map((e) => {
        const strIndex = e.name.lastIndexOf('.');
        const path = window.electron?.utils.onQueryFilePath(e.file);
        return {
          videoPath: path,
          rename: e.name.slice(0, strIndex),
          mode: 'audio',
          subtitleStyle: 'default',
          fontSizeMode: 'auto',
        } as Partial<CreateAssembleFormItem>;
      });
      onOpenModal(initList);
    },
    [error, info, onOpenModal],
  );

  return (
    <FileDragger accept={UploadVideoAccept} onResolve={handleResolve}>
      <Spinner loading={loading}>
        {newList.length >= 1 ? (
          <Wrapper>
            {newList.map((item, index) => (
              <FormatCard
                data={item}
                number={index}
                key={item.id + item.status}
                onRefresh={onRefresh}
              />
            ))}
          </Wrapper>
        ) : (
          <Empty title={'请将文件拖拽到此处'} desc={'目前仅支持 mp4/mkv/flv'} />
        )}
      </Spinner>
    </FileDragger>
  );
};

const Wrapper = styled.div``;
