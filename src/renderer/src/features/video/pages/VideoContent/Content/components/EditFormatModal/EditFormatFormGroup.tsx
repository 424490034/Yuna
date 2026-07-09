import React, { useMemo } from 'react';
import {
  FileSelectInput,
  FolderSelectInput,
  Form,
  Input,
  Select,
} from '../../../../../../../components/Form';
import { EditFormatFormLabel, EditFormatFormName } from './consts/form';
import { FormInstance } from 'antd';
import {
  FormatVideoType,
  UploadAudioType,
  UploadFileSelectAccept,
} from '../../../../../../../consts/video';

type EditFormatFormGroupProps = {
  form: FormInstance;
};

export const EditFormatFormGroup = ({ form }: EditFormatFormGroupProps) => {
  const filePath = Form.useWatch(EditFormatFormName.FilePath, form) as string;

  const typeOptions = useMemo(() => {
    const str = filePath;

    if (str) {
      const videoType = str.slice(str.lastIndexOf('.'));

      const isMusic =
        UploadAudioType.findIndex((item) => item === videoType) >= 0;

      if (isMusic) {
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
  }, [filePath]);

  return (
    <>
      <Form.Item
        label={EditFormatFormLabel[EditFormatFormName.Name]}
        name={EditFormatFormName.Name}
        rules={[
          {
            required: true,
            message: '请输入' + EditFormatFormLabel[EditFormatFormName.Name],
          },
        ]}
      >
        <Input
          placeholder="请输入"
          style={{
            width: '100%',
          }}
        />
      </Form.Item>
      <Form.Item
        label={EditFormatFormLabel[EditFormatFormName.FilePath]}
        name={EditFormatFormName.FilePath}
        rules={[
          {
            required: true,
            message:
              '请输入' + EditFormatFormLabel[EditFormatFormName.FilePath],
          },
        ]}
      >
        <FileSelectInput
          accept={UploadFileSelectAccept}
          placeholder="请输入"
          style={{
            width: '100%',
          }}
        />
      </Form.Item>
      <Form.Item
        label={EditFormatFormLabel[EditFormatFormName.Rename]}
        name={EditFormatFormName.Rename}
        rules={[
          {
            required: true,
            message: '请输入' + EditFormatFormLabel[EditFormatFormName.Rename],
          },
        ]}
      >
        <Input
          placeholder="请输入"
          style={{
            width: '100%',
          }}
        />
      </Form.Item>
      <Form.Item
        label={EditFormatFormLabel[EditFormatFormName.FormatType]}
        name={EditFormatFormName.FormatType}
        rules={[
          {
            required: true,
            message:
              '请选择' + EditFormatFormLabel[EditFormatFormName.FormatType],
          },
        ]}
        style={{
          width: '100%',
        }}
      >
        <Select options={typeOptions} />
      </Form.Item>
      <Form.Item
        label={EditFormatFormLabel[EditFormatFormName.ExportPath]}
        name={EditFormatFormName.ExportPath}
        tooltip="文件夹不存在时,会默认进行创建"
        rules={[
          {
            required: true,
            message:
              '请输入' + EditFormatFormLabel[EditFormatFormName.ExportPath],
          },
        ]}
      >
        <FolderSelectInput
          placeholder="请输入"
          style={{
            width: '100%',
          }}
        />
      </Form.Item>
    </>
  );
};
