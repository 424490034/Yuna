import { Button, Space, Tooltip } from 'antd';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  ReloadOutlined,
  DeleteOutlined,
  ExportOutlined,
} from '@ant-design/icons';

interface WebBrowserToolbarProps {
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  currentUrl: string;
  onGoBack: () => void;
  onGoForward: () => void;
  onRefresh: () => void;
  onClearCookies: () => void;
  onClearSiteData: () => void;
  onOpenExternal: () => void;
}

export const WebBrowserToolbar = ({
  canGoBack,
  canGoForward,
  isLoading,
  onGoBack,
  onGoForward,
  onRefresh,
  onClearCookies,
  onClearSiteData,
  onOpenExternal,
}: WebBrowserToolbarProps) => (
  <Space size="small">
    <Tooltip title="后退">
      <Button icon={<ArrowLeftOutlined />} disabled={!canGoBack} onClick={onGoBack} size="small" />
    </Tooltip>
    <Tooltip title="前进">
      <Button icon={<ArrowRightOutlined />} disabled={!canGoForward} onClick={onGoForward} size="small" />
    </Tooltip>
    <Tooltip title={isLoading ? '加载中...' : '刷新'}>
      <Button icon={<ReloadOutlined spin={isLoading} />} onClick={onRefresh} size="small" />
    </Tooltip>
    <Tooltip title="清除 Cookie">
      <Button icon={<DeleteOutlined />} onClick={onClearCookies} size="small" />
    </Tooltip>
    <Tooltip title="清除站点数据">
      <Button icon={<DeleteOutlined />} onClick={onClearSiteData} size="small" />
    </Tooltip>
    <Tooltip title="在外部浏览器中打开">
      <Button icon={<ExportOutlined />} onClick={onOpenExternal} size="small" />
    </Tooltip>
  </Space>
);