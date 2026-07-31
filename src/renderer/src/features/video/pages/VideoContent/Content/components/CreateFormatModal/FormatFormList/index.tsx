import React, { useCallback } from 'react';
import { Form } from '../../../../../../../../components/Form';
import { CreateFormatFormName } from '../consts/form';
import styled from 'styled-components';
import { FormatList } from './FormatList';
import { FileDragger } from '../../../../../../../../components/FileDragger';
import {
  UploadVideoAccept,
  UploadVideoType,
} from '../../../../../../../../consts/video';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { FormInstance } from 'antd';
import { FormatFormList as FormatFormListType } from '../consts/form';

type FormatFormListProps = {
  form: FormInstance;
};

export const FormatFormList = ({ form }: FormatFormListProps) => {
  const { info, error } = useMessage();

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      const files = Array.from(e.dataTransfer.files);

      const list = form.getFieldValue(
        CreateFormatFormName.VideoList,
      ) as FormatFormListType[];

      const newList: FormatFormListType[] = [];

      for (const item of files) {
        const name = item.name;
        const type = name.slice(name.lastIndexOf('.'));
        const isSupported = UploadVideoType.findIndex((t) => t === type) >= 0;

        if (isSupported) {
          const path = window.electron?.utils.onQueryFilePath(item);

          if (path) {
            const isRepeat = list.findIndex(
              (res) => res[CreateFormatFormName.FilePath] === path,
            );

            const isRepeatInBatch = newList.findIndex(
              (res) => res[CreateFormatFormName.FilePath] === path,
            );

            if (isRepeat === -1 && isRepeatInBatch === -1) {
              const strIndex = item.name.lastIndexOf('.');
              newList.push({
                [CreateFormatFormName.Name]: item.name,
                [CreateFormatFormName.FilePath]: path,
                [CreateFormatFormName.Rename]: item.name.slice(0, strIndex),
              });
            }
          }
        }
      }

      if (newList.length === 0) {
        error('未查询到支持转码格式或重复路径视频');
        return;
      }

      if (files.length !== newList.length) {
        info('转码格式仅支持mp4/mkv/flv/m4a/wav,已自动移除不兼容和重复视频');
      }

      form.setFieldValue(CreateFormatFormName.VideoList, [...list, ...newList]);
    },
    [error, form, info],
  );

  return (
    <FileDragger
      accept={UploadVideoAccept}
      onDrop={handleDrop}
      style={{
        width: '100%',
      }}
    >
      <Wrapper className="win11Scroll">
        <Form.List
          name={CreateFormatFormName.VideoList}
          rules={[
            {
              message: '请配置需要转码的视频',
              validator: (_, value) => {
                if (value && Array.isArray(value) && value.length > 0) {
                  return Promise.resolve();
                }
                return Promise.reject('请配置需要转码的视频');
              },
            },
          ]}
        >
          {(fields, { add, remove }) => (
            <FormatList form={form} fields={fields} add={add} remove={remove} />
          )}
        </Form.List>
      </Wrapper>
    </FileDragger>
  );
};

const Wrapper = styled.div`
  min-height: 200px;
  max-height: 350px;
`;
