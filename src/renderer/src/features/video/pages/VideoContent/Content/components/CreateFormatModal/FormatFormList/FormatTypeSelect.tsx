import { FormInstance } from 'antd';
import React, { useMemo } from 'react';
import { Form, Select } from '../../../../../../../../components/Form';
import {
  FormatVideoType,
  UploadAudioType,
} from '../../../../../../../../consts/video';
import { CreateFormatFormName, FormatFormList } from '../consts/form';
import { useWindowWrapperConfigContext } from '../../../../../../../../providers/windowWrapperConfig';

type FormatTypeSelectProps = {
  value?: string;
  onChange?: (data: string) => void;
  form: FormInstance;
  name: number;
};

export const FormatTypeSelect = ({
  form,
  name,
  ...rest
}: FormatTypeSelectProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const data = Form.useWatch(
    [CreateFormatFormName.VideoList, name],
    form,
  ) as FormatFormList;

  const typeOptions = useMemo(() => {
    const str = data?.[CreateFormatFormName.FilePath];

    if (str) {
      const videoType = str.slice(str.lastIndexOf('.'));

      const isMusic =
        UploadAudioType.findIndex((item) => item === videoType) >= 0;
      // info m4s 特殊处理
      if (isMusic || videoType === '.m4s') {
        return UploadAudioType.map((item) => {
          return {
            label: item.slice(1),
            value: item,
          };
        });
      }

      return FormatVideoType.map((item) => {
        return {
          label: item.slice(1),
          value: item,
        };
      });
    } else {
      return FormatVideoType.map((item) => {
        return {
          label: item.slice(1),
          value: item,
        };
      });
    }
  }, [data]);

  return (
    <Select
      {...rest}
      placeholder="转码格式"
      options={typeOptions}
      style={{
        width: '100%',
      }}
      getPopupContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
    />
  );
};
