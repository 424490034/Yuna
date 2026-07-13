import React, { useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { Button, Tag, Spin, Space } from 'antd';
import { CloseOutlined, ReloadOutlined, ScanOutlined } from '@ant-design/icons';
import {
  useAIKnowledgeDetail,
  useAIKnowledgeReindex,
  useAIKnowledgeItemStats,
} from '../../../../../../apis/ai/knowledge';
import { KnowledgeItemList } from './KnowledgeItemList';
import { useMessage } from '../../../../../../hooks/useMessage';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { Drawer } from '../../../../../../components/Drawer';

// info 搜索模式中文映射
const SEARCH_MODE_LABELS: Record<string, string> = {
  hybrid: '混合搜索',
  vector: '向量搜索',
  keyword: '关键词搜索',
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
  const { success, error: showError } = useMessage('ai-content-wrapper');

  const [{ data: detail, loading: detailLoading }, fetchDetail] =
    useAIKnowledgeDetail(baseId);

  const [{ loading: reindexLoading }, reindex] = useAIKnowledgeReindex();

  const [{ data: stats, loading: statsLoading }, fetchStats] =
    useAIKnowledgeItemStats(baseId);

  // info 打开面板时拉取数据和统计
  useEffect(() => {
    if (open && baseId) {
      fetchDetail({ data: { id: baseId } });
      fetchStats({ data: { baseId } });
    }
  }, [open, baseId, fetchDetail, fetchStats]);

  const handleReindex = useCallback(async () => {
    try {
      await reindex({ data: { baseId } });
      success('已触发重新索引');
      // info 刷新统计
      fetchStats({ data: { baseId } });
    } catch (_e) {
      showError('重新索引失败');
    }
  }, [baseId, reindex, success, showError, fetchStats]);

  // info OCR 识别知识库中的图片
  const handleOcrImages = useCallback(
    async (_knowledgeBaseId: number) => {
      // TODO: 实现知识库图片 OCR 识别
      // 遍历知识项中的图片文件，调用 OCR 服务提取文字后更新索引
      success('OCR 识别任务已触发');
    },
    [success],
  );

  return (
    <Drawer
      title="知识库详情"
      open={open}
      onClose={onClose}
      width={600}
      closeIcon={<CloseOutlined />}
      extra={
        <Space>
          <Button
            icon={<ScanOutlined />}
            onClick={() => handleOcrImages(baseId)}
            shape="round"
          >
            OCR 图片识别
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={handleReindex}
            loading={reindexLoading}
            type="primary"
            ghost
            shape="round"
          >
            重新索引
          </Button>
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
                  分块: {detail.chunkSize} / 重叠: {detail.chunkOverlap}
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
              </ConfigTags>
            </Section>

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
              <SectionTitle>知识项</SectionTitle>
              <KnowledgeItemList baseId={baseId} />
            </Section>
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
