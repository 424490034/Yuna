// info 「挂载与召回」管理弹窗（挂载管理 / 召回设置 / 回写策略 / 待审核与任务）
import { Tabs } from 'antd';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import { useMountAdmin } from './useMountAdmin';
import { useRecallSettingsAdmin } from './useRecallSettingsAdmin';
import { useReviewAdmin } from './useReviewAdmin';
import { KnowledgeMountPanel } from './KnowledgeMountPanel';
import { RecallSettingsPanel } from './RecallSettingsPanel';
import { WritebackSettingsPanel } from './WritebackSettingsPanel';
import { WritebackReviewPanel } from './WritebackReviewPanel';

// info 弹窗入参
export interface KnowledgeMountRecallModalProps {
  /** 是否打开 */
  open: boolean;
  /** 当前会话 ID */
  threadId?: string | null;
  /** 当前工作区根路径 */
  workspaceRoot?: string | null;
  /** 打开时默认页签（缺省挂载管理） */
  initialTab?: 'mounts' | 'recall' | 'writeback' | 'review';
  /** 关闭回调 */
  onClose: () => void;
}

/** 挂载与召回管理弹窗 */
export function KnowledgeMountRecallModal(props: KnowledgeMountRecallModalProps) {
  const { open, threadId, workspaceRoot, initialTab, onClose } = props;
  // info 三类数据控制器（打开时加载）
  const mountController = useMountAdmin({ open, threadId, workspaceRoot });
  const settingsController = useRecallSettingsAdmin({ open });
  const reviewController = useReviewAdmin({ open, threadId });

  const tabs = [
    {
      key: 'mounts',
      label: '挂载管理',
      children: (
        <KnowledgeMountPanel
          controller={mountController}
          threadId={threadId}
          workspaceRoot={workspaceRoot}
        />
      ),
    },
    {
      key: 'recall',
      label: '召回设置',
      children: <RecallSettingsPanel controller={settingsController} />,
    },
    {
      key: 'writeback',
      label: '回写策略',
      children: <WritebackSettingsPanel controller={settingsController} />,
    },
    {
      key: 'review',
      label: '待审核与任务',
      children: <WritebackReviewPanel controller={reviewController} />,
    },
  ];

  return (
    <EditorThemeModal
      title="挂载与召回"
      open={open}
      onCancel={onClose}
      footer={null}
      width={900}
      className="ref-kb-mount-recall-modal"
      wrapClassName="ref-kb-mount-recall-wrap"
    >
      <Tabs
        key={initialTab ?? 'mounts'}
        defaultActiveKey={initialTab ?? 'mounts'}
        items={tabs}
        className="ref-kb-mount-tabs"
      />
    </EditorThemeModal>
  );
}
