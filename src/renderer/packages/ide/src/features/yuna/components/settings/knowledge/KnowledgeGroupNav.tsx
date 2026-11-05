// info 知识库分组导航（全部/分组切换 + 新建/重命名/删除）
import { useCallback, useMemo, useState } from 'react';
import { Button, Dropdown, Input, Modal } from 'antd';
import { EditOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import type { KnowledgeGroup } from '../../../apis/knowledgeTypes';
import type { KnowledgeGroupsController } from './useKnowledgeGroups';

/** 分组导航入参 */
interface KnowledgeGroupNavProps {
  /** 分组列表 */
  groups: KnowledgeGroup[];
  /** 加载中 */
  loading: boolean;
  /** 当前分组 */
  selectedGroupId?: string;
  /** 知识库总数 */
  total: number;
  /** 分组控制器 */
  controller: KnowledgeGroupsController;
  /** 切换分组 */
  onSelectGroup: (groupId?: string) => void;
  /** 在指定分组下新建知识库 */
  onCreateInGroup: (groupId: string) => void;
}

/** 分组对话框状态 */
interface GroupDialogState {
  /** 是否打开 */
  open: boolean;
  /** 编辑的分组（undefined 为新建） */
  group?: KnowledgeGroup;
  /** 输入值 */
  name: string;
}

/** 初始对话框状态 */
const INITIAL_DIALOG: GroupDialogState = { open: false, name: '' };

/** 知识库分组导航 */
export function KnowledgeGroupNav(props: KnowledgeGroupNavProps) {
  const { groups, loading, selectedGroupId, total, controller, onSelectGroup, onCreateInGroup } =
    props;
  const [dialog, setDialog] = useState<GroupDialogState>(INITIAL_DIALOG);
  const [saving, setSaving] = useState(false);

  /** 打开新建对话框 */
  const openCreate = useCallback(() => {
    setDialog({ open: true, name: '' });
  }, []);

  /** 打开重命名对话框 */
  const openRename = useCallback((group: KnowledgeGroup) => {
    setDialog({ open: true, group, name: group.name });
  }, []);

  /** 关闭对话框 */
  const closeDialog = useCallback(() => setDialog(INITIAL_DIALOG), []);

  /** 提交分组名称 */
  const submitDialog = useCallback(async () => {
    const name = dialog.name.trim();
    if (!name) return;
    setSaving(true);
    const ok = dialog.group
      ? await controller.rename(dialog.group.id, name)
      : await controller.create(name);
    setSaving(false);
    if (ok) closeDialog();
  }, [closeDialog, controller, dialog.group, dialog.name]);

  /** 删除分组（确认后执行） */
  const confirmRemove = useCallback(
    (group: KnowledgeGroup) => {
      Modal.confirm({
        title: '确认删除分组',
        content: '删除分组不会删除其中的知识库，仅解除分组关联。',
        okText: '确认删除',
        cancelText: '取消',
        okButtonProps: { danger: true },
        getContainer: getYunaRootPopupContainer,
        onOk: async () => {
          const ok = await controller.remove(group.id);
          if (ok && selectedGroupId === group.id) onSelectGroup(undefined);
        },
      });
    },
    [controller, onSelectGroup, selectedGroupId],
  );

  /** 分组右键菜单 */
  const buildMenu = useCallback(
    (group: KnowledgeGroup) => ({
      items: [
        { key: 'rename', icon: <EditOutlined />, label: '重命名', onClick: () => openRename(group) },
        {
          key: 'delete',
          icon: <DeleteOutlined />,
          label: '删除分组',
          danger: true,
          onClick: () => confirmRemove(group),
        },
        { type: 'divider' as const },
        {
          key: 'create',
          icon: <PlusOutlined />,
          label: '在此分组新建',
          onClick: () => onCreateInGroup(group.id),
        },
      ],
    }),
    [confirmRemove, onCreateInGroup, openRename],
  );

  /** 全部分组计数 */
  const allCount = useMemo(() => total, [total]);

  return (
    <aside className="ref-kb-group-nav" aria-label="知识库分组">
      <div className="ref-kb-group-nav-head">
        <span className="ref-kb-group-nav-title">分组</span>
        <Button type="text" size="small" icon={<PlusOutlined />} onClick={openCreate} aria-label="新建分组" />
      </div>
      <div className="ref-kb-group-list">
        <button
          type="button"
          className={`ref-kb-group-item ${!selectedGroupId ? 'is-active' : ''}`}
          onClick={() => onSelectGroup(undefined)}
        >
          <span>全部</span>
          <span className="ref-kb-group-count">{allCount}</span>
        </button>
        {loading ? <div className="ref-kb-group-loading">加载中…</div> : null}
        {groups.map((group) => (
          <Dropdown key={group.id} trigger={['contextMenu']} menu={buildMenu(group)}>
            <button
              type="button"
              className={`ref-kb-group-item ${selectedGroupId === group.id ? 'is-active' : ''}`}
              onClick={() => onSelectGroup(group.id)}
            >
              <span className="ref-kb-group-name">{group.name}</span>
              <span className="ref-kb-group-actions">
                <EditOutlined
                  role="button"
                  aria-label="重命名分组"
                  onClick={(event) => {
                    event.stopPropagation();
                    openRename(group);
                  }}
                />
                <DeleteOutlined
                  role="button"
                  aria-label="删除分组"
                  onClick={(event) => {
                    event.stopPropagation();
                    confirmRemove(group);
                  }}
                />
              </span>
            </button>
          </Dropdown>
        ))}
      </div>

      <EditorThemeModal
        title={dialog.group ? '重命名分组' : '新建分组'}
        open={dialog.open}
        onCancel={closeDialog}
        onOk={() => void submitDialog()}
        okText="确认"
        cancelText="取消"
        confirmLoading={saving}
        okButtonProps={{ disabled: !dialog.name.trim() }}
      >
        <Input
          value={dialog.name}
          maxLength={20}
          placeholder="输入分组名称"
          onChange={(event) => setDialog((prev) => ({ ...prev, name: event.target.value }))}
          onPressEnter={() => void submitDialog()}
        />
      </EditorThemeModal>
    </aside>
  );
}
