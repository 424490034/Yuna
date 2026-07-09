/**
 * Update Settings Component
 * Displays update status and allows manual update checking/installation
 */
import { useEffect, useCallback } from 'react';
import { DownloadOutlined, LoadingOutlined, RocketOutlined, CloseCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button } from '../ui/button';
import { Progress } from '../ui/progress';
import { useUpdateStore } from '../../stores/update';
import { safeFormatDate } from '../../lib/utils';

/** 格式化字节数为可读字符串 */
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function UpdateSettings() {
  const {
    status,
    currentVersion,
    updateInfo,
    progress,
    error,
    isInitialized,
    autoInstallCountdown,
    init,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    cancelAutoInstall,
    clearError,
  } = useUpdateStore();

  /* 组件挂载时初始化 */
  useEffect(() => {
    init();
  }, [init]);

  /* 手动检查更新 */
  const handleCheckForUpdates = useCallback(async () => {
    clearError();
    await checkForUpdates();
  }, [checkForUpdates, clearError]);

  /* 渲染状态图标 */
  const renderStatusIcon = () => {
    switch (status) {
      case 'checking':
      case 'downloading':
        return (
          <LoadingOutlined style={{ fontSize: 16 }} className="text-muted-foreground" />
        );
      case 'available':
        return <DownloadOutlined style={{ fontSize: 16 }} className="text-primary" />;
      case 'downloaded':
        return <RocketOutlined style={{ fontSize: 16 }} className="text-primary" />;
      case 'error':
        return <ReloadOutlined style={{ fontSize: 16 }} className="text-destructive" />;
      default:
        return <ReloadOutlined style={{ fontSize: 16 }} className="text-muted-foreground" />;
    }
  };

  /* 渲染状态文字 */
  const renderStatusText = () => {
    if (
      status === 'downloaded' &&
      autoInstallCountdown != null &&
      autoInstallCountdown >= 0
    ) {
      return `${autoInstallCountdown} 秒后自动安装...`;
    }
    switch (status) {
      case 'checking':
        return '正在检查更新...';
      case 'downloading':
        return '正在下载更新...';
      case 'available':
        return `发现新版本 ${updateInfo?.version}`;
      case 'downloaded':
        return `已下载版本 ${updateInfo?.version}`;
      case 'error':
        return error || '更新失败';
      case 'not-available':
        return '已是最新版本';
      default:
        return '检查更新';
    }
  };

  /* 渲染操作按钮 */
  const renderAction = () => {
    switch (status) {
      case 'checking':
        return (
          <Button disabled variant="outline" size="sm">
            <LoadingOutlined style={{ fontSize: 16, marginRight: 8 }} />
            检查中...
          </Button>
        );
      case 'downloading':
        return (
          <Button disabled variant="outline" size="sm">
            <LoadingOutlined style={{ fontSize: 16, marginRight: 8 }} />
            下载中...
          </Button>
        );
      case 'available':
        return (
          <Button onClick={downloadUpdate} size="sm">
            <DownloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
            下载更新
          </Button>
        );
      case 'downloaded':
        if (autoInstallCountdown != null && autoInstallCountdown >= 0) {
          return (
            <Button onClick={cancelAutoInstall} size="sm" variant="outline">
              <CloseCircleOutlined style={{ fontSize: 16, marginRight: 8 }} />
              取消自动安装
            </Button>
          );
        }
        return (
          <Button onClick={installUpdate} size="sm" variant="default">
            <RocketOutlined style={{ fontSize: 16, marginRight: 8 }} />
            安装更新
          </Button>
        );
      case 'error':
        return (
          <Button onClick={handleCheckForUpdates} variant="outline" size="sm">
            <ReloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
            重试
          </Button>
        );
      default:
        return (
          <Button onClick={handleCheckForUpdates} variant="outline" size="sm">
            <ReloadOutlined style={{ fontSize: 16, marginRight: 8 }} />
            检查更新
          </Button>
        );
    }
  };

  if (!isInitialized) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <LoadingOutlined style={{ fontSize: 16 }} />
        <span>加载中...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Current Version */}
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <p className="text-sm font-medium">当前版本</p>
          <p className="text-2xl font-bold">v{currentVersion}</p>
        </div>
        {renderStatusIcon()}
      </div>

      {/* Status */}
      <div className="flex items-center justify-between py-3 border-t border-b">
        <p className="text-sm text-muted-foreground">{renderStatusText()}</p>
        {renderAction()}
      </div>

      {/* Download Progress */}
      {status === 'downloading' && progress && (
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span>
              {formatBytes(progress.transferred)} /{' '}
              {formatBytes(progress.total)}
            </span>
            <span>{formatBytes(progress.bytesPerSecond)}/s</span>
          </div>
          <Progress value={progress.percent} className="h-2" />
          <p className="text-xs text-muted-foreground text-center">
            {Math.round(progress.percent)}% 完成
          </p>
        </div>
      )}

      {/* Update Info */}
      {updateInfo && (status === 'available' || status === 'downloaded') && (
        <div className="rounded-lg bg-muted p-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-medium">版本 {updateInfo.version}</p>
            {updateInfo.releaseDate && (
              <p className="text-sm text-muted-foreground">
                {safeFormatDate(updateInfo.releaseDate, '-', (d) => d.toLocaleDateString())}
              </p>
            )}
          </div>
          {updateInfo.releaseNotes && (
            <div className="text-sm text-muted-foreground prose prose-sm max-w-none">
              <p className="font-medium text-foreground mb-1">更新内容</p>
              <p className="whitespace-pre-wrap">{updateInfo.releaseNotes}</p>
            </div>
          )}
        </div>
      )}

      {/* Error Details */}
      {status === 'error' && error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/10 p-4 text-red-600 dark:text-red-400 text-sm">
          <p className="font-medium mb-1">错误详情</p>
          <p>{error}</p>
        </div>
      )}

      {/* Help Text */}
      <p className="text-xs text-muted-foreground">
        定期检查更新以获取最新功能和安全修复
      </p>
    </div>
  );
}

export default UpdateSettings;
