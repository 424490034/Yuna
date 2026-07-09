import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import {
  useAIKKDesktopOpen,
  useAIKKDesktopShow,
  useAIKKDesktopStatus,
} from '../../../../../../apis/ai/aiKK';
import type { AIKKDesktopStatus } from '../../../../../../apis/ai/aiKK';

/** 桌面状态文案 */
const getDesktopStatusText = (status: AIKKDesktopStatus | null): string => {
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

/** aiKK 配置向导桌面显示编辑器 */
export function AIKKSetupWizardDesktopEditor() {
  /** 桌面状态 */
  const [desktopStatus, setDesktopStatus] = useState<AIKKDesktopStatus | null>(null);
  /** 桌面状态请求 */
  const [, queryDesktopStatus] = useAIKKDesktopStatus(true);
  /** 桌面开启请求 */
  const [, openDesktop] = useAIKKDesktopOpen();
  /** 桌面显示请求 */
  const [, showDesktop] = useAIKKDesktopShow();
  /** 桌面状态请求引用 */
  const queryDesktopStatusRef = useRef(queryDesktopStatus);
  queryDesktopStatusRef.current = queryDesktopStatus;

  /** 打开桌面 */
  const handleOpenDesktop = useCallback(async () => {
    const response = await openDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
    }
  }, [openDesktop]);

  /** 显示桌面 */
  const handleShowDesktop = useCallback(async () => {
    const response = await showDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
    }
  }, [showDesktop]);

  useEffect(() => {
    void queryDesktopStatusRef.current().then((response) => {
      if (response?.data?.success) {
        setDesktopStatus(response.data.data);
      }
    });
  }, []);

  return (
    <div className="rounded-lg border border-border/70 bg-background/60 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-foreground/80">桌面助手状态</span>
        <Badge variant={desktopStatus?.isVisible ? 'success' : 'secondary'}>
          {getDesktopStatusText(desktopStatus)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={(): void => void handleOpenDesktop()}
          className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
        >
          开启桌面助手
        </Button>
        <Button
          variant="outline"
          onClick={(): void => void handleShowDesktop()}
          className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
        >
          显示桌面助手
        </Button>
      </div>
    </div>
  );
}

export default AIKKSetupWizardDesktopEditor;
