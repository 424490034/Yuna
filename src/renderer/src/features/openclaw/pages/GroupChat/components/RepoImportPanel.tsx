/**
 * 仓库导入面板
 * 文件夹选择 + 扫描触发 + 结果预览
 */
import React, { useCallback, useMemo } from 'react';
import { Button } from 'antd';
import { FolderSelectInput } from '../../../../../components/Form/FolderSelectInput';
import { useRepoImport } from '../hooks/useRepoImport';
import { useRepoImportStore } from '../stores/repoImportStore';
import { RepoScanResult } from './RepoScanResult';
import { ImportProgressDialog } from './ImportProgressDialog';
import { AgentPreviewPanel } from './AgentPreviewPanel';
import {
  RepoImportPanelWrapper,
  ScanRow,
  FolderInputWrapper,
  ScanResultArea,
  EmptyState,
  ErrorTip,
} from './RepoImportPanelStyles';

/* 仓库导入面板组件 */
export const RepoImportPanel: React.FC = () => {
  const scanning = useRepoImportStore((s) => s.scanning);
  const importing = useRepoImportStore((s) => s.importing);
  const scanResult = useRepoImportStore((s) => s.scanResult);
  const error = useRepoImportStore((s) => s.error);
  const importProgress = useRepoImportStore((s) => s.importProgress);
  const previewIndex = useRepoImportStore((s) => s.previewIndex);
  const clearScanResult = useRepoImportStore((s) => s.clearScanResult);

  const { scanRepo, importSelected, retryFailed, selectedCount, totalCount } =
    useRepoImport();

  /* 当前选择的文件夹路径（本地状态） */
  const [currentPath, setCurrentPath] = React.useState('');

  /* 路径变更处理 */
  const handlePathChange = useCallback(
    (newPath?: string) => {
      if (newPath !== currentPath) {
        setCurrentPath(newPath || '');
        /* 切换目录后清空扫描结果 */
        clearScanResult();
      }
    },
    [currentPath, clearScanResult],
  );

  /* 扫描按钮点击 */
  const handleScan = useCallback(() => {
    if (!currentPath.trim()) {
      return;
    }
    scanRepo(currentPath);
  }, [currentPath, scanRepo]);

  /* 导入按钮点击 */
  const handleImport = useCallback(() => {
    importSelected();
  }, [importSelected]);

  /* 是否可以扫描 */
  const canScan = useMemo(() => {
    return currentPath.trim().length > 0 && !scanning;
  }, [currentPath, scanning]);

  /* 是否可以导入 */
  const canImport = useMemo(() => {
    return selectedCount > 0 && !importing;
  }, [selectedCount, importing]);

  return (
    <RepoImportPanelWrapper>
      {/* 目录输入行 */}
      <ScanRow>
        <FolderInputWrapper>
          <FolderSelectInput
            value={currentPath}
            onChange={handlePathChange}
            placeholder="选择仓库目录"
          />
        </FolderInputWrapper>
        <Button
          type="primary"
          loading={scanning}
          onClick={handleScan}
          disabled={!canScan}
        >
          {scanning ? '扫描中...' : scanResult ? '重新扫描' : '扫描仓库'}
        </Button>
      </ScanRow>

      {/* 错误提示 */}
      {error && <ErrorTip>{error}</ErrorTip>}

      {/* 扫描结果区域 */}
      {scanResult && (
        <ScanResultArea>
          <RepoScanResult
            canImport={canImport}
            onImport={handleImport}
            selectedCount={selectedCount}
            totalCount={totalCount}
          />
        </ScanResultArea>
      )}

      {/* 空状态（扫描过但无结果） */}
      {!scanResult && !error && !scanning && currentPath && (
        <EmptyState>选择目录后点击&ldquo;扫描仓库&rdquo;开始</EmptyState>
      )}

      {/* 导入进度弹窗 */}
      {importProgress && <ImportProgressDialog onRetryFailed={retryFailed} />}

      {/* Agent预览编辑面板 */}
      {previewIndex !== null && <AgentPreviewPanel />}
    </RepoImportPanelWrapper>
  );
};
