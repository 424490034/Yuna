/**
 * 文件共享浏览器 — 文件上传模态框
 * 使用 antd Modal + Upload.Dragger 支持拖拽上传
 */
import React, { useCallback, useState } from 'react';
import { Modal, Upload, Button, message } from 'antd';
import type { UploadProps, UploadFile } from 'antd';
import { InboxOutlined } from '@ant-design/icons';

const { Dragger } = Upload;

type UploadModalProps = {
  /** 上传接口路径 */
  uploadRoutePath: string;
  /** 当前目录 URL 路径 */
  currentBaseUrl: string;
  /** 是否显示 */
  visible: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 上传成功后回调 */
  onSuccess: () => void;
};

export const UploadModal: React.FC<UploadModalProps> = ({
  uploadRoutePath,
  currentBaseUrl,
  visible,
  onClose,
  onSuccess,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  /** 文件选择前的处理（阻止 antd Upload 自动上传，交由手动触发） */
  const handleBeforeUpload = useCallback(
    (file: File) => {
      setSelectedFile(file);

      // 返回 false 阻止 antd Upload 自动上传
      return false;
    },
    [],
  );

  /** 执行上传 */
  const handleUpload = useCallback(async () => {
    if (!selectedFile || !uploadRoutePath) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('file', selectedFile);

    try {
      const target = new URL(uploadRoutePath, window.location.origin);
      if (currentBaseUrl) {
        target.searchParams.set('baseUrl', currentBaseUrl);
      }
      const response = await fetch(target.toString(), {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          message?: string;
        } | null;
        throw new Error(payload?.message || '上传失败');
      }

      message.success('上传成功');
      setSelectedFile(null);
      setTimeout(onSuccess, 1500);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '上传失败');
    } finally {
      setUploading(false);
    }
  }, [selectedFile, uploadRoutePath, currentBaseUrl, onSuccess]);

  /** 重置状态后关闭 */
  const handleClose = useCallback(() => {
    setSelectedFile(null);
    setUploading(false);
    onClose();
  }, [onClose]);

  /** 移除已选文件 */
  const handleRemove: UploadProps['onRemove'] = useCallback(() => {
    setSelectedFile(null);
  }, []);

  return (
    <Modal
      title="文件上传"
      open={visible}
      onCancel={handleClose}
      footer={[
        <Button key="cancel" onClick={handleClose}>
          取消
        </Button>,
        <Button
          key="upload"
          type="primary"
          loading={uploading}
          disabled={!selectedFile}
          onClick={handleUpload}
        >
          {uploading ? '上传中...' : '开始上传'}
        </Button>,
      ]}
      destroyOnClose
    >
      <Dragger
        beforeUpload={handleBeforeUpload}
        onRemove={handleRemove}
        fileList={
          selectedFile
            ? ([
                {
                  uid: selectedFile.name,
                  name: selectedFile.name,
                  status: 'done' as const,
                  originFileObj: selectedFile as unknown as UploadFile['originFileObj'],
                },
              ] as UploadFile[])
            : []
        }
        maxCount={1}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">点击或拖拽文件到此区域上传</p>
      </Dragger>
    </Modal>
  );
};
