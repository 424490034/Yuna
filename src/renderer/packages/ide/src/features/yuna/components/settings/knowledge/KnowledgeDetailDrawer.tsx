// info 知识库详情抽屉（基本信息 / 健康 / 统计 / 进度 / 知识项 / 召回测试）
import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Drawer, Progress, Space, Spin, Tag, Tooltip } from 'antd';
import {
  CloseOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
  ScanOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { useKnowledgeProgress } from '../../../apis/knowledgeProgress';
import type { KnowledgeItem } from '../../../apis/knowledgeTypes';
import { KnowledgeItemList } from './KnowledgeItemList';
import { KnowledgeRecallTest } from './KnowledgeRecallTest';
import { KnowledgeItemAddDialog } from './KnowledgeItemAddDialog';
import { KnowledgeRagConfigDialog } from './KnowledgeRagConfigDialog';
import { KnowledgeFilePreview } from './KnowledgeFilePreview';
import { useKnowledgeDetail, useKnowledgeIndexActions } from './useKnowledgeDetail';
import { SEARCH_MODE_LABEL } from './knowledgeUi';

/** 详情抽屉入参 */
interface KnowledgeDetailDrawerProps {
  /** 知识库 ID */
  baseId: number;
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 知识库元数据变更 */
  onChanged: () => void;
}

/** 知识库详情抽屉 */
export function KnowledgeDetailDrawer(props: KnowledgeDetailDrawerProps) {
  const { baseId, open, onClose, onChanged } = props;
  const { detail, stats, health, loading, actionLoading, refreshKey, reload, runAction, repairHealth } =
    useKnowledgeDetail({ baseId, open });
  const actions = useKnowledgeIndexActions(baseId);
  const { progressList } = useKnowledgeProgress(baseId, open);
  const [addOpen, setAddOpen] = useState(false);
  const [ragOpen, setRagOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<KnowledgeItem | null>(null);

  /** 关闭详情：同时清空内嵌子弹层状态，避免关闭后残留孤儿弹窗 */
  const handleClose = useCallback(() => {
    setAddOpen(false);
    setRagOpen(false);
    setPreviewItem(null);
    onClose();
  }, [onClose]);

  /** 当前活跃进度 */
  const currentProgress = useMemo(
    () =>
      progressList.find(
        (job) => job.progress < 100 && job.status !== 'failed' && job.status !== 'cancelled',
      ),
    [progressList],
  );

  return (
    <Drawer
      title={`知识库详情：${detail?.name ?? ''}`}
      open={open}
      onClose={handleClose}
      size={720}
      closeIcon={<CloseOutlined />}
      getContainer={getYunaRootPopupContainer}
      destroyOnHidden
      rootClassName="ref-builtin-drawer ref-kb-drawer"
      extra={
        <Space size={4}>
          <Tooltip title="RAG 配置">
            <Button type="text" shape="circle" icon={<SettingOutlined />} onClick={() => setRagOpen(true)} />
          </Tooltip>
          <Tooltip title="OCR 图片识别">
            <Button
              type="text"
              shape="circle"
              icon={<ScanOutlined />}
              loading={actionLoading === 'ocr'}
              onClick={() => void runAction('ocr', actions.ocr, 'OCR 任务已触发')}
            />
          </Tooltip>
          <Tooltip title="扫描目录">
            <Button
              type="text"
              shape="circle"
              icon={<FolderOpenOutlined />}
              loading={actionLoading === 'scan'}
              onClick={() => void runAction('scan', actions.scan, '目录扫描已触发')}
            />
          </Tooltip>
          <Tooltip title="重建索引并扫描目录">
            <Button
              type="text"
              shape="circle"
              icon={<ReloadOutlined />}
              loading={actionLoading === 'reindex'}
              onClick={() => void runAction('reindex', actions.reindex, '重建索引已触发')}
            />
          </Tooltip>
        </Space>
      }
    >
      <Spin spinning={loading}>
        <div className="ref-kb-detail">
          <section className="ref-kb-detail-section">
            <h3 className="ref-kb-detail-title">基本信息</h3>
            <div className="ref-kb-detail-grid">
              <span className="ref-kb-detail-label">名称</span>
              <span>{detail?.name ?? '-'}</span>
              <span className="ref-kb-detail-label">描述</span>
              <span>{detail?.description || '-'}</span>
              <span className="ref-kb-detail-label">根目录</span>
              <span className="ref-kb-detail-mono">{detail?.rootPath ?? '-'}</span>
            </div>
          </section>

          <section className="ref-kb-detail-section">
            <h3 className="ref-kb-detail-title">RAG 配置</h3>
            <div className="ref-kb-card-tags">
              <Tag>分块 {detail?.chunkSize} / 重叠 {detail?.chunkOverlap}</Tag>
              <Tag>{detail ? SEARCH_MODE_LABEL[detail.searchMode] : '-'}</Tag>
              <Tag>阈值 {detail?.threshold}</Tag>
              <Tag>返回 {detail?.documentCount} 条</Tag>
              <Tag>{detail?.embeddingModelId ? '向量已启用' : '仅关键词'}</Tag>
            </div>
          </section>

          <section className="ref-kb-detail-section">
            <h3 className="ref-kb-detail-title">
              索引健康
              {actionLoading === 'repair' ? <span className="ref-kb-detail-inline">修复中…</span> : null}
            </h3>
            {health?.health ? (
              health.health.healthy ? (
                <Alert type="success" showIcon message={`索引一致，共 ${health.health.unitCount} 个索引分块`} />
              ) : (
                <Alert
                  type="warning"
                  showIcon
                  message={`检测到 ${health.health.issues.length} 个知识项索引异常`}
                  description={`另有 ${health.health.orphanSearchTextCount} 条残留索引，建议立即修复。`}
                  action={
                    <Button
                      size="small"
                      type="primary"
                      loading={actionLoading === 'repair'}
                      onClick={() => void repairHealth()}
                    >
                      一键修复
                    </Button>
                  }
                />
              )
            ) : (
              <span className="ref-kb-muted">暂无健康数据</span>
            )}
          </section>

          {currentProgress ? (
            <section className="ref-kb-detail-section">
              <h3 className="ref-kb-detail-title">索引进度</h3>
              <Progress
                percent={currentProgress.progress}
                size="small"
                format={(percent) => currentProgress.message || `${percent}%`}
              />
            </section>
          ) : null}

          <section className="ref-kb-detail-section">
            <h3 className="ref-kb-detail-title">知识项统计</h3>
            {stats ? (
              <div className="ref-kb-card-tags">
                <Tag>总计 {stats.total}</Tag>
                <Tag>完成 {stats.completed}</Tag>
                <Tag>处理中 {stats.reading + stats.embedding}</Tag>
                <Tag>待处理 {stats.idle}</Tag>
                <Tag>失败 {stats.failed}</Tag>
              </div>
            ) : (
              <span className="ref-kb-muted">暂无统计数据</span>
            )}
          </section>

          <section className="ref-kb-detail-section">
            <div className="ref-kb-detail-section-head">
              <h3 className="ref-kb-detail-title">知识项</h3>
              <Button size="small" type="primary" onClick={() => setAddOpen(true)}>
                添加
              </Button>
            </div>
            <KnowledgeItemList
              baseId={baseId}
              progressList={progressList}
              refreshKey={refreshKey}
              onPreview={setPreviewItem}
            />
          </section>

          <section className="ref-kb-detail-section">
            <h3 className="ref-kb-detail-title">召回测试</h3>
            <KnowledgeRecallTest baseId={baseId} />
          </section>
        </div>
      </Spin>

      <KnowledgeItemAddDialog
        baseId={baseId}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSuccess={() => {
          setAddOpen(false);
          void reload();
        }}
      />
      {detail ? (
        <KnowledgeRagConfigDialog
          base={detail}
          itemCount={stats?.total}
          open={ragOpen}
          onClose={() => setRagOpen(false)}
          onSaved={() => {
            void reload();
            onChanged();
          }}
          onRestoreNeeded={() => {
            handleClose();
            onChanged();
          }}
        />
      ) : null}
      {previewItem ? (
        <KnowledgeFilePreview
          itemId={previewItem.id}
          itemName={previewItem.name}
          itemType={previewItem.type}
          open
          onClose={() => setPreviewItem(null)}
        />
      ) : null}
    </Drawer>
  );
}
