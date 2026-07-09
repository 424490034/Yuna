import React from 'react';
import { InputProps } from 'antd';
import { Input } from '..';
import { openSeleteFile } from '../../../utils/ipcRenderer';
import { EllipsisOutlined } from '@ant-design/icons';

type FileSelectInputProps = {
  onChange?: (data?: string) => void;
  value?: string;
} & Omit<InputProps, 'addonAfter' | 'onChange'>;

export const FileSelectInput = ({
  value,
  disabled,
  placeholder,
  onBlur,
  onChange,
  accept,
}: FileSelectInputProps) => {
  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openSeleteFile(value || '', {
      filters: [
        {
          name: accept ? 'file' : 'Images',
          extensions: accept ? accept.split(',') : ['jpg', '.jpeg', 'png'],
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
    <Input
      placeholder={placeholder}
      readOnly
      value={value}
      disabled={disabled}
      onBlur={onBlur}
      accept={accept}
      addonAfter={
        <EllipsisOutlined onClick={disabled ? undefined : handleChoosePath} />
      }
      onClick={handleChoosePath}
    />
  );
};
