import { CloudUploadOutlined, FileTextOutlined } from '@ant-design/icons';
import { Button, Drawer, Progress, Space, Typography } from 'antd';
import type { ChangeEvent, RefObject } from 'react';
import { UploadProgress } from '../styled';
import type { UploadState } from '../types';

/** 上传抽屉属性 */
type UploadDrawerProps = {
  open: boolean;
  isSessionReady: boolean;
  uploadState: UploadState;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onSelectFile: () => void;
  onUploadFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onOpenRecords: () => void;
};

/** 文件上传抽屉 */
export const UploadDrawer = ({
  open,
  isSessionReady,
  uploadState,
  fileInputRef,
  onClose,
  onSelectFile,
  onUploadFile,
  onOpenRecords,
}: UploadDrawerProps) => (
  <Drawer title="上传文件" open={open} onClose={onClose} placement="bottom" height="62%">
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Text type="secondary">
        文件会保存到电脑下载目录下 yuanShareFile 子目录，或桌面端配置的自定义目录。
      </Typography.Text>
      <Button type="primary" size="large" block icon={<CloudUploadOutlined />} disabled={!isSessionReady || uploadState.uploading} onClick={onSelectFile}>
        选择手机文件
      </Button>
      <input ref={fileInputRef} type="file" hidden onChange={onUploadFile} />
      {uploadState.uploading ? (
        <UploadProgress>
          <Typography.Text>{uploadState.fileName}</Typography.Text>
          <Progress percent={uploadState.percent} />
        </UploadProgress>
      ) : null}
      <Button block icon={<FileTextOutlined />} onClick={onOpenRecords}>
        查看上传记录
      </Button>
    </Space>
  </Drawer>
);
