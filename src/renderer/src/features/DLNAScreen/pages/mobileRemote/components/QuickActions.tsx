import { AppstoreOutlined, CloudUploadOutlined, FileTextOutlined, FolderOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { QuickActions as QuickActionsWrap } from '../styled';
import type { RemoteDrawerType } from '../types';

/** 快捷操作属性 */
type QuickActionsProps = {
  isSessionReady: boolean;
  onOpenDrawer: (drawerType: RemoteDrawerType) => void;
};

/** 手机遥控器快捷操作 */
export const QuickActions = ({ isSessionReady, onOpenDrawer }: QuickActionsProps) => (
  <QuickActionsWrap>
    <Button icon={<AppstoreOutlined />} onClick={() => onOpenDrawer('device')} disabled={!isSessionReady}>
      设备
    </Button>
    <Button icon={<CloudUploadOutlined />} onClick={() => onOpenDrawer('upload')} disabled={!isSessionReady}>
      上传文件
    </Button>
    <Button icon={<FileTextOutlined />} onClick={() => onOpenDrawer('records')} disabled={!isSessionReady}>
      上传记录
    </Button>
    <Button icon={<FolderOutlined />} onClick={() => onOpenDrawer('sharedFolder')} disabled={!isSessionReady}>
      共享文件
    </Button>
  </QuickActionsWrap>
);
