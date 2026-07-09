import { InputProps } from 'antd';
import React from 'react';
import { openFileDialog } from '../../../utils/ipcRenderer';
import { Input } from '../Input';
import { EllipsisOutlined } from '@ant-design/icons';

type FolderSelectInputProps = {
  onChange?: (data?: string) => void;
  value?: string;
} & Omit<InputProps, 'value' | 'onChange'>;

export const FolderSelectInput = ({
  placeholder,
  value,
  onChange,
  disabled,
}: FolderSelectInputProps) => {
  // 选择保存位置
  const handleChoosePath = async () => {
    const newPath = await openFileDialog(value?.replaceAll('/', '\\') || '');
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
      addonAfter={
        <EllipsisOutlined onClick={disabled ? undefined : handleChoosePath} />
      }
      onClick={handleChoosePath}
    />
  );
};
