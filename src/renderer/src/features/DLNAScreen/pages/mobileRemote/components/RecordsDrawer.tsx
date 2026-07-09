import { DeleteOutlined, DesktopOutlined } from '@ant-design/icons';
import { Button, Drawer, Empty, List, Space, Typography } from 'antd';
import { RecordItem, RecordTitle } from '../styled';
import { formatFileSize, formatTime } from '../utils/format';
import type { DLNARemoteUploadRecordClient } from '../../../../../../../main/utils/nodeServer/server/dlnaRemote/uploadUtils';
import type { RemoteConfig } from '../types';

/** 上传记录抽屉属性 */
type RecordsDrawerProps = {
  open: boolean;
  records: DLNARemoteUploadRecordClient[];
  queryUploadsLoading: boolean;
  castUploadLoading: boolean;
  deleteUploadLoading: boolean;
  openFileLoading: boolean;
  remoteConfig?: RemoteConfig;
  onClose: () => void;
  onRefresh: () => void;
  onCastRecord: (record: DLNARemoteUploadRecordClient) => void;
  onDeleteRecord: (record: DLNARemoteUploadRecordClient) => void;
  onOpenFile: (record: DLNARemoteUploadRecordClient) => void;
};

/** 上传记录抽屉 */
export const RecordsDrawer = ({
  open,
  records,
  queryUploadsLoading,
  castUploadLoading,
  deleteUploadLoading,
  openFileLoading,
  remoteConfig,
  onClose,
  onRefresh,
  onCastRecord,
  onDeleteRecord,
  onOpenFile,
}: RecordsDrawerProps) => (
  <Drawer title="上传记录" open={open} onClose={onClose} placement="bottom" height="82%">
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Button block loading={queryUploadsLoading} onClick={onRefresh}>
        刷新记录
      </Button>
      <List
        dataSource={records}
        locale={{ emptyText: <Empty description="暂无上传记录" /> }}
        renderItem={(record) => (
          <List.Item>
            <RecordItem>
              <RecordTitle>{record.originalName}</RecordTitle>
              <Typography.Text type="secondary">
                {formatFileSize(record.size)} · 上传 {formatTime(record.uploadedAt)}
              </Typography.Text>
              <Typography.Text type="secondary">最近投屏 {formatTime(record.lastCastAt)}</Typography.Text>
              <Space>
                <Button type="primary" loading={castUploadLoading} onClick={() => onCastRecord(record)}>
                  投屏
                </Button>
                {remoteConfig?.allowSystemOpen && (
                  <Button icon={<DesktopOutlined />} loading={openFileLoading} onClick={() => onOpenFile(record)}>
                    系统打开
                  </Button>
                )}
                <Button danger icon={<DeleteOutlined />} loading={deleteUploadLoading} onClick={() => onDeleteRecord(record)}>
                  删除
                </Button>
              </Space>
            </RecordItem>
          </List.Item>
        )}
      />
    </Space>
  </Drawer>
);
