// info 挂载管理面板：挂载列表 + 新增/编辑/删除与弹窗
import { useCallback, useState } from 'react';
import { Button, Empty, Popconfirm, message } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { KnowledgeMountDraft, KnowledgeMountRecord } from '../../../../apis/knowledgeMount';
import type { MountAdminController } from './useMountAdmin';
import { MountFormModal } from './MountFormModal';

// info 面板入参
export interface KnowledgeMountPanelProps {
  /** 挂载数据控制器 */
  controller: MountAdminController;
  /** 当前会话 ID */
  threadId?: string | null;
  /** 当前工作区根路径 */
  workspaceRoot?: string | null;
}

// info 展示标签
const TARGET_LABEL: Record<KnowledgeMountRecord['targetKind'], string> = {
  project: '项目',
  session: '会话',
};

// info 写入模式文案
function writeModeLabel(mode: KnowledgeMountRecord['writeMode']): string {
  if (mode === 'none') {
    return '仅召回';
  }
  return mode === 'audit' ? '审核写入' : '直接写入';
}

// info 根据知识库 ID 查名称
function baseNameOf(controller: MountAdminController, baseId: number): string {
  return controller.bases.find((base) => base.id === baseId)?.name ?? `知识库 #${baseId}`;
}

/** 挂载管理面板 */
export function KnowledgeMountPanel(props: KnowledgeMountPanelProps) {
  const { controller, threadId, workspaceRoot } = props;
  const { bases, mounts, loading } = controller;
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<KnowledgeMountRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  /** 打开新增弹窗 */
  const openCreate = useCallback((): void => {
    setEditing(null);
    setFormOpen(true);
  }, []);

  /** 打开编辑弹窗 */
  const openEdit = useCallback((record: KnowledgeMountRecord): void => {
    setEditing(record);
    setFormOpen(true);
  }, []);

  /** 提交挂载保存 */
  const submitMount = useCallback(
    async (draft: KnowledgeMountDraft): Promise<void> => {
      setSaving(true);
      try {
        await controller.save(draft);
        message.success('挂载已保存');
        setFormOpen(false);
        setEditing(null);
      } catch {
        message.error('挂载保存失败，请检查路径与知识库');
      } finally {
        setSaving(false);
      }
    },
    [controller],
  );

  /** 删除挂载 */
  const removeMount = useCallback(
    async (id: string): Promise<void> => {
      setDeletingId(id);
      try {
        await controller.remove(id);
        message.success('挂载已删除');
      } catch {
        message.error('挂载删除失败');
      } finally {
        setDeletingId(null);
      }
    },
    [controller],
  );

  return (
    <div className="ref-kb-mount-panel">
      <div className="ref-kb-mount-toolbar">
        <span className="ref-kb-muted">仅已挂载且参与召回的知识库会进入模型上下文；未挂载不召回、不读取。</span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={openCreate}
          disabled={saving || deletingId !== null || loading}
        >
          新增挂载
        </Button>
      </div>
      {loading ? (
        <div className="ref-kb-muted ref-kb-mount-loading">正在加载挂载…</div>
      ) : mounts.length === 0 ? (
        <Empty description="尚未配置挂载；新增并保存后模型才会主动检索知识库" />
      ) : (
        <div className="ref-kb-mount-list">
          {mounts.map((record) => (
            <div className="ref-kb-mount-row" key={record.id}>
              <div className="ref-kb-mount-info">
                <div className="ref-kb-mount-head">
                  <span className="ref-kb-mount-base">{baseNameOf(controller, record.knowledgeBaseId)}</span>
                  <span className="ref-kb-status-ref">{TARGET_LABEL[record.targetKind]}</span>
                  <span className="ref-kb-muted">{record.enabled ? '已启用' : '已停用'}</span>
                  <span className="ref-kb-muted">{record.recallEnabled ? '参与召回' : '仅写入'}</span>
                  <span className="ref-kb-muted">{writeModeLabel(record.writeMode)}</span>
                </div>
                <div className="ref-kb-mount-target" title={record.targetId}>
                  {record.targetId}
                </div>
              </div>
              <div className="ref-kb-mount-actions">
                <Button
                  type="text"
                  icon={<EditOutlined />}
                  title="编辑挂载"
                  aria-label="编辑挂载"
                  disabled={saving || deletingId !== null}
                  onClick={() => openEdit(record)}
                />
                <Popconfirm
                  title="确认删除该挂载？"
                  description="删除后该目标不再自动召回此知识库"
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true, loading: deletingId === record.id }}
                  onConfirm={() => removeMount(record.id)}
                  disabled={saving || deletingId !== null}
                >
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    title="删除挂载"
                    aria-label="删除挂载"
                    loading={deletingId === record.id}
                    disabled={saving || deletingId !== null}
                  />
                </Popconfirm>
              </div>
            </div>
          ))}
        </div>
      )}
      <MountFormModal
        open={formOpen}
        record={editing}
        bases={bases}
        threadId={threadId}
        workspaceRoot={workspaceRoot}
        saving={saving}
        onCancel={() => {
          if (!saving) {
            setFormOpen(false);
            setEditing(null);
          }
        }}
        onSubmit={submitMount}
      />
    </div>
  );
}
