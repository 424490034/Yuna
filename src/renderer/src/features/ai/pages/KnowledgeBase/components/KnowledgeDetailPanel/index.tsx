import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Button, Tag, Spin, Space, Progress, Alert, Tooltip } from 'antd';
import {
  CloseOutlined,
  ReloadOutlined,
  ScanOutlined,
  PlusOutlined,
  SettingOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import {
  useAIKnowledgeDetail,
  useAIKnowledgeReindex,
  useAIKnowledgeScanDirectory,
  useAIKnowledgeItemStats,
  useAIKnowledgeOcr,
  useAIKnowledgeProgress,
  useAIKnowledgeRestore,
  useAIKnowledgeHealth,
} from '../../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../../hooks/useMessage';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { Drawer } from '../../../../../../components/Drawer';
import { KnowledgeItemList } from './KnowledgeItemList';
import { RecallTestPanel } from '../RecallTestPanel';
import { ItemAddModal } from '../ItemAddModal';
import RagConfigPanel from '../RagConfigPanel';

// info 搜索模式中文映射
const SEARCH_MODE_LABELS: Record<string, string> = {
  hybrid: '混合搜索',
  vector: '向量搜索',
  keyword: '关键词搜索',
};

// info 文件处理器中文映射
const FILE_PROCESSOR_LABELS: Record<string, string> = {
  auto: '自动检测',
  pdf: 'PDF 解析引擎',
  docx: 'DOCX 解析引擎',
  xlsx: 'XLSX 解析引擎',
  csv: 'CSV 解析引擎',
  text: '文本解析引擎',
  html: 'HTML 解析引擎',
  json: 'JSON 解析引擎',
};

type KnowledgeDetailPanelProps = {
  baseId: number;
  open: boolean;
  onClose: () => void;
};

export const KnowledgeDetailPanel = ({
  baseId,
  open,
  onClose,
}: KnowledgeDetailPanelProps) => {
  const { success, error: showError } = useMessage();

  const [{ data: detail, loading: detailLoading }, fetchDetail] =
    useAIKnowledgeDetail(baseId);

  const [{ loading: reindexLoading }, reindex] = useAIKnowledgeReindex();

  // info 目录扫描（把 rootPath 下新文件按文件名去重后导入）
  const [{ loading: scanLoading }, scanDirectory] = useAIKnowledgeScanDirectory();

  const [{ data: stats, loading: statsLoading }, fetchStats] =
    useAIKnowledgeItemStats(baseId);

  // info 添加知识项弹窗
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);

  // info 列表刷新信号：新增/删除/重索引终态后自增，驱动知识项列表重新拉取
  const [refreshKey, setRefreshKey] = useState(0);
  // info 自增刷新信号
  const bumpRefresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  // info RAG 配置弹窗
  const [ragConfigOpen, setRagConfigOpen] = useState(false);

  // info 知识库恢复 API
  const [, restore] = useAIKnowledgeRestore();

  // info OCR 识别
  const [ocrLoading, setOcrLoading] = useState(false);
  const [{ loading: ocrRequestLoading }, ocr] = useAIKnowledgeOcr();

  // info 索引健康检查 / 一键修复
  const [{ data: healthResponse, loading: healthLoading }, fetchHealth] =
    useAIKnowledgeHealth();
  const health = healthResponse?.health;
  const [repairHealthLoading, setRepairHealthLoading] = useState(false);

  // info 打开面板时拉取数据和统计
  useEffect(() => {
    if (open && baseId) {
      fetchDetail({ data: { id: baseId } });
      fetchStats({ data: { baseId } });
      fetchHealth({ data: { baseId } });
    }
  }, [open, baseId, fetchDetail, fetchStats, fetchHealth]);

  // info 进度轮询：触发重新索引后开始轮询，完成后停止
  const [progressPolling, setProgressPolling] = useState(false);
  // info 本次触发任务返回的 jobId 列表，用于精确判定终态刷新
  // info 快速完成的任务（空目录扫描仅十几毫秒）不会产生 hasActive 跃迁，必须按 jobId 判定
  const [pendingJobIds, setPendingJobIds] = useState<string[]>([]);
  const { progressList, hasActive } = useAIKnowledgeProgress(
    baseId,
    progressPolling && open,
  );

  // info 任务终态后停止轮询，并刷新统计、健康状态与知识项列表
  const refreshAfterJob = useCallback(() => {
    setProgressPolling(false);
    // info 刷新统计与索引健康状态
    fetchStats({ data: { baseId } });
    fetchHealth({ data: { baseId } });
    // info 任务进入终态后刷新知识项列表（最终一致性兜底）
    bumpRefresh();
  }, [baseId, fetchStats, fetchHealth, bumpRefresh]);

  // info 长任务兜底：当进度完成时（hasActive 跃迁 true→false）停止轮询并刷新
  const prevHasActive = useRef(false);
  useEffect(() => {
    if (prevHasActive.current && !hasActive) {
      setPendingJobIds([]);
      refreshAfterJob();
    }
    prevHasActive.current = hasActive;
  }, [hasActive, refreshAfterJob]);

  // info 快速任务主路径：触发时记录的 jobId 全部到达终态即刷新
  // info 覆盖「任务在首轮轮询前就已完成」的场景（此时 hasActive 从未变 true，跃迁不触发）
  useEffect(() => {
    if (pendingJobIds.length === 0) return;
    const allSettled = pendingJobIds.every((id) => {
      const p = progressList.find((item) => item.jobId === id);
      return (
        p &&
        (p.status === 'completed' ||
          p.status === 'failed' ||
          p.status === 'cancelled')
      );
    });
    if (allSettled) {
      setPendingJobIds([]);
      refreshAfterJob();
    }
  }, [pendingJobIds, progressList, refreshAfterJob]);

  // info 当前活跃进度（取第一个）
  const currentProgress = progressList.find(
    (p) =>
      p.progress < 100 && p.status !== 'failed' && p.status !== 'cancelled',
  );

  // info 重新索引：先扫描目录导入新增文件，再重建既有知识项
  const handleReindex = useCallback(async () => {
    try {
      const res = await reindex({ data: { baseId } });
      // info 记录任务 jobId，终态时精确刷新列表
      if (res.data?.jobId) {
        setPendingJobIds((prev) => [...prev, res.data.jobId]);
      }
      success('已触发重新索引（含目录扫描）');
      // info 立即启动进度轮询，实时展示扫描与重建进度
      setProgressPolling(true);
      // info 刷新统计
      fetchStats({ data: { baseId } });
    } catch (_e) {
      showError('重新索引失败');
    }
  }, [baseId, reindex, success, showError, fetchStats]);

  // info 扫描目录：把 rootPath 下新文件按文件名去重后导入并索引
  const handleScan = useCallback(async () => {
    try {
      const res = await scanDirectory({ data: { baseId } });
      // info 记录任务 jobId，终态时精确刷新列表
      if (res.data?.jobId) {
        setPendingJobIds((prev) => [...prev, res.data.jobId]);
      }
      success('已触发目录扫描');
      // info 立即启动进度轮询，实时展示扫描进度
      setProgressPolling(true);
      fetchStats({ data: { baseId } });
    } catch (_e) {
      showError('目录扫描失败');
    }
  }, [baseId, scanDirectory, success, showError, fetchStats]);

  // info OCR 识别知识库中的图片
  const handleOcrImages = useCallback(async () => {
    setOcrLoading(true);
    try {
      const res = await ocr({ data: { baseId } });
      success(res.data.message || 'OCR 识别任务已触发');
      // info 刷新统计
      fetchStats({ data: { baseId } });
    } catch (_e) {
      showError('OCR 识别失败');
    } finally {
      setOcrLoading(false);
    }
  }, [baseId, ocr, success, showError, fetchStats]);

  // info 一键修复索引不一致：清理残留索引行并对问题知识项重新索引
  const handleRepairHealth = useCallback(async () => {
    setRepairHealthLoading(true);
    try {
      const res = await fetchHealth({ data: { baseId, repair: true } });
      const repairedCount = res.data.repair?.reindexedItemIds.length ?? 0;
      success(
        repairedCount > 0
          ? `已提交 ${repairedCount} 个知识项重新索引`
          : '已清理索引残留数据',
      );
      fetchStats({ data: { baseId } });
      if (repairedCount > 0) {
        setProgressPolling(true);
      }
    } catch (_e) {
      showError('索引修复失败');
    } finally {
      setRepairHealthLoading(false);
    }
  }, [baseId, fetchHealth, fetchStats, success, showError]);

  // info 嵌入模型变更需要重建知识库
  const handleRestoreBase = useCallback(
    async (_embeddingModelId: string) => {
      try {
        await restore({
          data: {
            sourceBaseId: baseId,
            name: detail?.name ? `${detail.name} (重建)` : undefined,
          },
        });
        success('知识库重建任务已触发，请在列表查看新知识库');
        setRagConfigOpen(false);
        onClose();
      } catch (_e) {
        showError('知识库重建失败');
      }
    },
    [baseId, detail, restore, success, showError, onClose],
  );

  return (
    <Drawer
      title="知识库详情"
      open={open}
      onClose={onClose}
      width={600}
      zIndex={16000}
      closeIcon={<CloseOutlined />}
      extra={
        <Space size={4}>
          {/* info 操作按钮统一收纳为图标，文字说明用 Tooltip 展示，避免挤压标题区 */}
          <Tooltip title="RAG 配置">
            <Button
              type="text"
              shape="circle"
              icon={<SettingOutlined />}
              onClick={() => setRagConfigOpen(true)}
            />
          </Tooltip>
          <Tooltip title="OCR 图片识别">
            <Button
              type="text"
              shape="circle"
              icon={<ScanOutlined />}
              loading={ocrLoading || ocrRequestLoading}
              onClick={handleOcrImages}
            />
          </Tooltip>
          <Tooltip title="扫描目录">
            <Button
              type="text"
              shape="circle"
              icon={<FolderOpenOutlined />}
              loading={scanLoading}
              onClick={handleScan}
            />
          </Tooltip>
          <Tooltip title="重建索引（并扫描目录）">
            <Button
              type="text"
              shape="circle"
              icon={<ReloadOutlined />}
              loading={reindexLoading}
              onClick={handleReindex}
            />
          </Tooltip>
        </Space>
      }
    >
      <Spin spinning={detailLoading}>
        {detail && (
          <>
            {/* info 知识库基本信息 */}
            <Section>
              <SectionTitle>基本信息</SectionTitle>
              <InfoGrid>
                <InfoItem>
                  <InfoLabel>名称</InfoLabel>
                  <InfoValue>{detail.name}</InfoValue>
                </InfoItem>
                {detail.description && (
                  <InfoItem>
                    <InfoLabel>描述</InfoLabel>
                    <InfoValue>{detail.description}</InfoValue>
                  </InfoItem>
                )}
                <InfoItem>
                  <InfoLabel>根目录</InfoLabel>
                  <InfoValue mono>{detail.rootPath}</InfoValue>
                </InfoItem>
              </InfoGrid>
            </Section>

            {/* info RAG 配置摘要 */}
            <Section>
              <SectionTitle>RAG 配置</SectionTitle>
              <ConfigTags>
                <Tag color="blue">
                  分块: {detail.chunkSize} tokens / 重叠: {detail.chunkOverlap}
                </Tag>
                <Tag color="purple">
                  搜索:{' '}
                  {SEARCH_MODE_LABELS[detail.searchMode] || detail.searchMode}
                </Tag>
                {detail.searchMode === 'hybrid' && (
                  <Tag color="geekblue">权重: {detail.hybridAlpha}</Tag>
                )}
                <Tag color="green">阈值: {detail.threshold}</Tag>
                <Tag color="orange">返回: {detail.documentCount} 条</Tag>
                {detail.fileProcessorId && (
                  <Tag color="cyan">
                    文件解析:{' '}
                    {FILE_PROCESSOR_LABELS[detail.fileProcessorId] ||
                      detail.fileProcessorId}
                  </Tag>
                )}
              </ConfigTags>
            </Section>

            {/* info 索引健康：出现「有分块却召不回」的静默失效时给出告警与一键修复 */}
            <Section>
              <SectionTitle>
                索引健康
                {healthLoading && <Spin size="small" style={{ marginLeft: 8 }} />}
              </SectionTitle>
              {health &&
                (health.healthy ? (
                  <Alert
                    type="success"
                    showIcon
                    message={`索引一致：共 ${health.unitCount} 个索引分块，未发现缺失项`}
                  />
                ) : (
                  <Alert
                    type="warning"
                    showIcon
                    message={`检测到 ${health.issues.length} 个知识项索引异常${
                      health.orphanSearchTextCount > 0
                        ? `，另有 ${health.orphanSearchTextCount} 条残留索引`
                        : ''
                    }`}
                    description="这些问题不会报错，但对应内容检索时召不回，建议立即修复（将重新索引问题项并清理残留）。"
                    action={
                      <Button
                        size="small"
                        type="primary"
                        loading={repairHealthLoading}
                        onClick={handleRepairHealth}
                      >
                        一键修复
                      </Button>
                    }
                  />
                ))}
            </Section>

            {/* info 索引进度条 */}
            {currentProgress && (
              <Section>
                <SectionTitle>
                  索引进度
                  {currentProgress.progress > 0 && (
                    <ProgressPercent>
                      {currentProgress.progress}%
                    </ProgressPercent>
                  )}
                </SectionTitle>
                <Progress
                  percent={currentProgress.progress}
                  strokeColor={{
                    '0%': '#108ee9',
                    '100%': '#87d068',
                  }}
                  format={(percent) => currentProgress.message || `${percent}%`}
                />
              </Section>
            )}

            {/* info 知识项统计 */}
            <Section>
              <SectionTitle>
                知识项统计
                {statsLoading && (
                  <Spin size="small" style={{ marginLeft: 8 }} />
                )}
              </SectionTitle>
              {stats && (
                <ConfigTags>
                  <Tag>总计: {stats.total}</Tag>
                  <Tag color="success">完成: {stats.completed}</Tag>
                  <Tag color="processing">
                    处理中: {stats.reading + stats.embedding}
                  </Tag>
                  <Tag color="default">待处理: {stats.idle}</Tag>
                  <Tag color="error">失败: {stats.failed}</Tag>
                </ConfigTags>
              )}
            </Section>

            {/* info 知识项列表 */}
            <Section>
              <SectionTitle
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span>知识项</span>
                <Button
                  type="primary"
                  size="small"
                  icon={<PlusOutlined />}
                  shape="round"
                  onClick={() => setAddItemModalOpen(true)}
                >
                  添加
                </Button>
              </SectionTitle>
              <KnowledgeItemList
                baseId={baseId}
                progressList={progressList}
                refreshKey={refreshKey}
              />
            </Section>

            {/* info 添加知识项弹窗 */}
            <ItemAddModal
              baseId={baseId}
              open={addItemModalOpen}
              onClose={() => setAddItemModalOpen(false)}
              onSuccess={() => {
                setAddItemModalOpen(false);
                fetchStats({ data: { baseId } });
                // info 新增成功后刷新知识项列表
                bumpRefresh();
              }}
            />

            {/* info 召回测试 */}
            <Section>
              <SectionTitle>召回测试</SectionTitle>
              <RecallTestPanel baseId={baseId} />
            </Section>

            {/* info RAG 配置弹窗 */}
            <RagConfigPanel
              base={detail}
              itemCount={stats?.total}
              open={ragConfigOpen}
              onClose={() => setRagConfigOpen(false)}
              onSuccess={() => {
                fetchDetail({ data: { id: baseId } });
                fetchStats({ data: { baseId } });
              }}
              onRestore={handleRestoreBase}
            />
          </>
        )}
      </Spin>
    </Drawer>
  );
};

const Section = styled.div`
  margin-bottom: 24px;
`;

const SectionTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextColor};
  margin-bottom: 12px;
  display: flex;
  align-items: center;
`;

const InfoGrid = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const InfoItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const InfoLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const InfoValue = styled.span<{ mono?: boolean }>`
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
  font-family: ${({ mono }) => (mono ? 'monospace' : 'inherit')};
  word-break: break-all;
`;

const ConfigTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

const ProgressPercent = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin-left: 8px;
`;
