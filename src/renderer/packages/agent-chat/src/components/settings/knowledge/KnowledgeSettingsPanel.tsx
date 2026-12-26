// info 知识库设置面板（分组导航 + 列表 + 新建/编辑/恢复/向量模型/详情）
import { useCallback, useState } from 'react';
import { Button, Input, Pagination, Select, message } from 'antd';
import { BookOutlined, HistoryOutlined, PlusOutlined, SettingOutlined } from '@ant-design/icons';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import {
  useKnowledgeBaseDelete,
  useKnowledgeBaseEdit,
  useKnowledgeBaseRestore,
} from '../../../apis/knowledgeBase';
import type { KnowledgeBaseModel } from '../../../apis/knowledgeTypes';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';
import { useKnowledgeBaseList } from './useKnowledgeBaseList';
import { useKnowledgeGroups } from './useKnowledgeGroups';
import { KnowledgeGroupNav } from './KnowledgeGroupNav';
import { KnowledgeList } from './KnowledgeList';
import { KnowledgeFormDialog } from './KnowledgeFormDialog';
import { KnowledgeDetailDrawer } from './KnowledgeDetailDrawer';
import { VectorModelManager } from './VectorModelManager';
import { KnowledgeMountRecallModal } from './mountRecall/KnowledgeMountRecallModal';

// info 面板可选入参（当前会话/工作区，用于挂载快捷选择）
export interface KnowledgeSettingsPanelProps {
  /** 当前会话 ID */
  threadId?: string | null;
  /** 当前工作区根路径 */
  workspaceRoot?: string | null;
}

/** 知识库设置面板 */
export function KnowledgeSettingsPanel(props: KnowledgeSettingsPanelProps = {}) {
  const { threadId, workspaceRoot } = props;
  const listController = useKnowledgeBaseList();
  const groupController = useKnowledgeGroups();
  const [formOpen, setFormOpen] = useState(false);
  const [editingBase, setEditingBase] = useState<KnowledgeBaseModel | undefined>();
  const [defaultGroupId, setDefaultGroupId] = useState<string | undefined>();
  const [detailBaseId, setDetailBaseId] = useState<number | null>(null);
  const [vectorOpen, setVectorOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreSourceId, setRestoreSourceId] = useState<number | undefined>();
  const [restoring, setRestoring] = useState(false);
  const [, deleteBase] = useKnowledgeBaseDelete();
  const [, editBase] = useKnowledgeBaseEdit();
  const [, restoreBase] = useKnowledgeBaseRestore();
  const [mountRecallOpen, setMountRecallOpen] = useState(false);

  /** 打开新建 */
  const openCreate = useCallback((groupId?: string) => {
    setEditingBase(undefined);
    setDefaultGroupId(groupId);
    setFormOpen(true);
  }, []);

  /** 打开编辑 */
  const openEdit = useCallback((base: KnowledgeBaseModel) => {
    setEditingBase(base);
    setDefaultGroupId(undefined);
    setFormOpen(true);
  }, []);

  /** 删除知识库 */
  const removeBase = useCallback(
    (base: KnowledgeBaseModel) => {
      settingsOverlayConfirm({
        title: '确认删除知识库？',
        content: `删除后将无法恢复：${base.name}`,
        okText: '删除',
        cancelText: '取消',
        danger: true,
        onOk: async () => {
          try {
            await deleteBase({ data: { id: base.id } });
            message.success('知识库已删除');
            listController.refresh();
            void groupController.reload();
          } catch {
            message.error('知识库删除失败');
          }
        },
      });
    },
    [deleteBase, groupController, listController],
  );

  /** 移动知识库到分组 */
  const moveToGroup = useCallback(
    async (baseId: number, groupId?: string) => {
      try {
        await editBase({ data: { id: baseId, groupId } });
        message.success('已移动知识库');
        listController.refresh();
        void groupController.reload();
      } catch {
        message.error('移动知识库失败');
      }
    },
    [editBase, groupController, listController],
  );

  /** 恢复知识库 */
  const submitRestore = useCallback(async () => {
    if (!restoreSourceId) return;
    setRestoring(true);
    try {
      await restoreBase({ data: { sourceBaseId: restoreSourceId } });
      message.success('知识库恢复成功');
      setRestoreOpen(false);
      setRestoreSourceId(undefined);
      listController.refresh();
    } catch {
      message.error('知识库恢复失败');
    } finally {
      setRestoring(false);
    }
  }, [listController, restoreBase, restoreSourceId]);

  const changed = useCallback(() => {
    listController.refresh();
    void groupController.reload();
  }, [groupController, listController]);

  return (
    <div className="ref-settings-panel ref-kb-panel" data-testid="settings-knowledge-panel">
      <div className="ref-kb-lead-row">
        <p className="ref-settings-lead">
          管理知识库、文档索引与向量模型；知识库将在 AI 对话中作为可检索的上下文来源。
        </p>
        <div className="ref-kb-lead-actions">
          <Button
            icon={<BookOutlined />}
            title="挂载与召回"
            aria-label="挂载与召回"
            onClick={() => setMountRecallOpen(true)}
          />
          <Button
            icon={<HistoryOutlined />}
            title="恢复知识库"
            aria-label="恢复知识库"
            onClick={() => setRestoreOpen(true)}
          />
          <Button
            icon={<SettingOutlined />}
            title="向量模型管理"
            aria-label="向量模型管理"
            onClick={() => setVectorOpen(true)}
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            title="新建知识库"
            aria-label="新建知识库"
            onClick={() => openCreate()}
          />
        </div>
      </div>

      <div className="ref-kb-layout">
        <KnowledgeGroupNav
          groups={groupController.groups}
          loading={groupController.loading}
          selectedGroupId={listController.selectedGroupId}
          total={listController.total}
          controller={groupController}
          onSelectGroup={listController.onSelectGroup}
          onCreateInGroup={openCreate}
        />
        <div className="ref-kb-main">
          <div className="ref-kb-toolbar">
            <Input.Search
              allowClear
              placeholder="搜索知识库"
              defaultValue={listController.searchName}
              onSearch={(value) => listController.onSearch(value.trim())}
              className="ref-kb-search"
            />
          </div>
          <KnowledgeList
            list={listController.list}
            loading={listController.loading}
            groups={groupController.groups}
            onOpenDetail={(baseId) => setDetailBaseId(baseId)}
            onEdit={openEdit}
            onDelete={removeBase}
            onMoveToGroup={(baseId, groupId) => void moveToGroup(baseId, groupId)}
          />
          {listController.total > 0 ? (
            <div className="ref-kb-pagination">
              <Pagination
                showSizeChanger
                current={listController.page}
                pageSize={listController.pageSize}
                total={listController.total}
                onChange={listController.onPageChange}
                showTotal={(count) => `共 ${count} 条`}
              />
            </div>
          ) : null}
        </div>
      </div>

      <KnowledgeFormDialog
        open={formOpen}
        base={editingBase}
        groups={groupController.groups}
        defaultGroupId={defaultGroupId}
        onClose={() => setFormOpen(false)}
        onSaved={changed}
      />

      <KnowledgeDetailDrawer
        baseId={detailBaseId ?? 0}
        open={detailBaseId !== null}
        onClose={() => setDetailBaseId(null)}
        onChanged={changed}
      />

      <VectorModelManager open={vectorOpen} onClose={() => setVectorOpen(false)} />

      <KnowledgeMountRecallModal
        open={mountRecallOpen}
        threadId={threadId}
        workspaceRoot={workspaceRoot}
        onClose={() => setMountRecallOpen(false)}
      />

      <EditorThemeModal
        title="恢复知识库"
        open={restoreOpen}
        onCancel={() => setRestoreOpen(false)}
        onOk={() => void submitRestore()}
        okText="恢复"
        cancelText="取消"
        confirmLoading={restoring}
        okButtonProps={{ disabled: !restoreSourceId }}
        width={480}
      >
        <Select
          value={restoreSourceId}
          onChange={setRestoreSourceId}
          placeholder="选择要恢复的知识库"
          className="ref-kb-full"
          options={listController.list.map((item) => ({ label: item.name, value: item.id }))}
        />
      </EditorThemeModal>
    </div>
  );
}

export default KnowledgeSettingsPanel;
