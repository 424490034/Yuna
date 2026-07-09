import { useCallback, useEffect, useMemo, useState } from 'react';
import { DesktopOutlined, EyeOutlined, EyeInvisibleOutlined } from '@ant-design/icons';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import { useMessage } from '../../../../../../hooks/useMessage';
import {
  useAIKKDesktopHide,
  useAIKKDesktopOpen,
  useAIKKDesktopShow,
  useAIKKDesktopStatus,
} from '../../../../../../apis/ai/aiKK';
import type {
  AIKKDesktopStatus,
  AIKKDesktopStatusResponse,
} from '../../../../../../apis/ai/aiKK';

/** 读取桌面接口错误 */
const getDesktopError = (
  response: AIKKDesktopStatusResponse | null | undefined,
): string | null => {
  if (response?.success === false) {
    return response.error;
  }
  return null;
};

/** 桌面状态文案 */
const getDesktopText = (status: AIKKDesktopStatus | null): string => {
  if (!status) {
    return '未获取';
  }
  if (status.isVisible) {
    return '已显示';
  }
  if (status.isCreated) {
    return '已创建未显示';
  }
  if (status.config.isEnabled) {
    return '已启用未创建';
  }
  return '未开启';
};

/** 桌面状态徽章 */
const getDesktopVariant = (status: AIKKDesktopStatus | null) => {
  if (!status) {
    return 'secondary';
  }
  if (status.error) {
    return 'destructive';
  }
  return status.config.isEnabled ? 'success' : 'secondary';
};

/** KK 桌面助手控制卡片 */
export function AIKKDesktopControlCard() {
  /** 消息提示 */
  const { success, error } = useMessage();

  /** 桌面状态 */
  const [desktopStatus, setDesktopStatus] = useState<AIKKDesktopStatus | null>(null);

  /** 桌面状态请求 */
  const [{ loading: statusLoading }, queryStatus] = useAIKKDesktopStatus(true);

  /** 打开桌面窗口请求 */
  const [{ loading: openLoading }, openDesktop] = useAIKKDesktopOpen();

  /** 显示桌面窗口请求 */
  const [{ loading: showLoading }, showDesktop] = useAIKKDesktopShow();

  /** 隐藏桌面窗口请求 */
  const [{ loading: hideLoading }, hideDesktop] = useAIKKDesktopHide();

  /** 是否加载中 */
  const loading = useMemo(
    () => statusLoading || openLoading || showLoading || hideLoading,
    [hideLoading, openLoading, showLoading, statusLoading],
  );

  /** 刷新桌面状态 */
  const refreshStatus = useCallback(async () => {
    const response = await queryStatus();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
      return;
    }
    error(getDesktopError(response?.data) ?? '获取桌面助手状态失败');
  }, [error, queryStatus]);

  /** 打开桌面助手 */
  const handleOpen = useCallback(async () => {
    const response = await openDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
      success('桌面助手已开启');
      return;
    }
    error(getDesktopError(response?.data) ?? '开启桌面助手失败');
  }, [error, openDesktop, success]);

  /** 显示桌面助手 */
  const handleShow = useCallback(async () => {
    const response = await showDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
      success('桌面助手已显示');
      return;
    }
    error(getDesktopError(response?.data) ?? '显示桌面助手失败');
  }, [error, showDesktop, success]);

  /** 隐藏桌面助手 */
  const handleHide = useCallback(async () => {
    const response = await hideDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
      success('桌面助手已隐藏');
      return;
    }
    error(getDesktopError(response?.data) ?? '隐藏桌面助手失败');
  }, [error, hideDesktop, success]);

  useEffect(() => {
    void refreshStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
          桌面助手
        </h3>
        <p className="text-[13px] text-muted-foreground mt-1">
          在设置页直接开启、显示或隐藏 KK 独立桌面窗口
        </p>
      </div>

      <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <DesktopOutlined className="text-lg" />
            <span className="font-medium text-[14px]">当前状态</span>
          </div>
          <Badge variant={getDesktopVariant(desktopStatus)}>
            {getDesktopText(desktopStatus)}
          </Badge>
        </div>

        {desktopStatus?.error && (
          <div className="rounded-lg border border-destructive/40 bg-background/60 p-3 text-[13px] text-destructive">
            {desktopStatus.error}
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <Button
            variant="default"
            size="icon"
            icon={<DesktopOutlined style={{ fontSize: 15 }} />}
            onClick={(): void => void handleOpen()}
            disabled={loading}
            title="开启桌面助手"
            aria-label="开启桌面助手"
            className="bg-primary text-primary-foreground border-none hover:bg-primary/90"
          />
          <Button
            variant="outline"
            size="icon"
            icon={<EyeOutlined style={{ fontSize: 15 }} />}
            onClick={(): void => void handleShow()}
            disabled={loading}
            title="显示桌面助手"
            aria-label="显示桌面助手"
            className="bg-background/60 border-border hover:bg-muted"
          />
          <Button
            variant="outline"
            size="icon"
            icon={<EyeInvisibleOutlined style={{ fontSize: 15 }} />}
            onClick={(): void => void handleHide()}
            disabled={loading}
            title="隐藏桌面助手"
            aria-label="隐藏桌面助手"
            className="bg-background/60 border-border hover:bg-muted"
          />
        </div>
      </div>
    </div>
  );
}

export default AIKKDesktopControlCard;
