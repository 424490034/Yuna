import React, { useCallback, useMemo } from 'react';
import { Upload, Button, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadProps } from 'antd';
import { RcFile } from 'antd/es/upload';
import type { UploadFile } from 'antd/es/upload/interface';

interface FileUploadProps {
  value?: UploadFile<RcFile>[];
  onChange?: (fileList: UploadFile<RcFile>[]) => void;
  accept?: string;
  placeholder?: string;
  disabled?: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({
  value,
  onChange,
  accept,
  placeholder = '点击选择文件',
  disabled = false,
}) => {
  const fileList = useMemo<UploadFile<RcFile>[]>(() => {
    return value ?? [];
  }, [value]);

  const handleChange = useCallback<NonNullable<UploadProps['onChange']>>(
    (info) => {
      const { fileList: newFileList } = info;
      onChange?.(newFileList as UploadFile<RcFile>[]);
    },
    [onChange],
  );

  const beforeUpload = useCallback(
    (file: File) => {
      // 检查文件类型
      if (accept) {
        const acceptTypes = accept.split(',').map((type) => type.trim());
        const fileExtension = '.' + (file.name.split('.').pop()?.toLowerCase() || '');

        const pass = acceptTypes.some(
          (type) =>
            type === fileExtension || file.type.includes(type.replace('.', '')),
        );
        if (!pass) {
          message.error(`请选择 ${accept} 格式的文件`);
          return false;
        }
      }

      // 检查文件大小（限制为 100MB）
      const isLt100M = file.size / 1024 / 1024 < 100;
      if (!isLt100M) {
        message.error('文件大小不能超过 100MB');
        return false;
      }

      return false; // 阻止自动上传
    },
    [accept],
  );

  const handleRemove = useCallback(() => {
    onChange?.([]);
  }, [onChange]);

  return (
    <Upload
      fileList={fileList}
      onChange={handleChange}
      beforeUpload={beforeUpload}
      onRemove={handleRemove}
      accept={accept}
      disabled={disabled}
      maxCount={1}
      showUploadList={{
        showRemoveIcon: true,
        showDownloadIcon: false,
      }}
    >
      {fileList.length === 0 && (
        <Button icon={<UploadOutlined />} disabled={disabled}>
          {placeholder}
        </Button>
      )}
    </Upload>
  );
};
