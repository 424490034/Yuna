// info 知识库分组导航组件
import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Button, Dropdown, Input, Modal as AntdModal, Spin, Typography } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import {
  useAIKnowledgeGroupList,
  useAIKnowledgeGroupCreate,
  useAIKnowledgeGroupRename,
  useAIKnowledgeGroupDelete,
  type KnowledgeGroup,
} from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useKnowledgeBaseStoreContext } from '../providers/useKnowledgeBaseStore';

const { Text } = Typography;

type GroupNavProps = {
  selectedGroupId?: string;
  onSelectGroup: (groupId?: string) => void;
  totalKnowledgeCount?: number;
};

export const GroupNav = ({
  selectedGroupId,
  onSelectGroup,
  totalKnowledgeCount,
}: GroupNavProps) => {
  const [, fetchGroups] = useAIKnowledgeGroupList();
  const [, createGroup] = useAIKnowledgeGroupCreate();
  const [, renameGroup] = useAIKnowledgeGroupRename();
  const [, deleteGroup] = useAIKnowledgeGroupDelete();

  const { success, error: showError } = useMessage();

  // info 当前窗口容器 ID：静态 confirm 需挂到该容器，与页面其他弹层同层
  const { containerId } = useWindowWrapperConfigContext();

  // info 从 Store 获取分组列表和新建相关操作
  const { onSetDefaultGroupId, onUpdateEditingItem, onUpdateModalOpen } =
    useKnowledgeBaseStoreContext();

  const [groups, setGroups] = useState<KnowledgeGroup[]>([]);
  const [loading, setLoading] = useState(false);

  // info 创建分组弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createLoading, setCreateLoading] = useState(false);

  // info 重命名弹窗
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameId, setRenameId] = useState('');
  const [renameName, setRenameName] = useState('');
  const [renameLoading, setRenameLoading] = useState(false);

  // info 加载分组列表
  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchGroups({ data: undefined });
      setGroups(result?.data || []);
    } catch {
      // info 静默失败
    } finally {
      setLoading(false);
    }
  }, [fetchGroups]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  // info 创建分组
  const handleCreate = useCallback(async () => {
    if (!createName.trim()) return;
    setCreateLoading(true);
    try {
      await createGroup({ data: { name: createName.trim() } });
      success('分组创建成功');
      setCreateOpen(false);
      setCreateName('');
      loadGroups();
    } catch (err) {
      showError(`创建失败: ${String(err)}`);
    } finally {
      setCreateLoading(false);
    }
  }, [createName, createGroup, success, showError, loadGroups]);

  // info 重命名分组
  const handleRename = useCallback(async () => {
    if (!renameName.trim()) return;
    setRenameLoading(true);
    try {
      await renameGroup({ data: { id: renameId, name: renameName.trim() } });
      success('重命名成功');
      setRenameOpen(false);
      loadGroups();
    } catch (err) {
      showError(`重命名失败: ${String(err)}`);
    } finally {
      setRenameLoading(false);
    }
  }, [renameId, renameName, renameGroup, success, showError, loadGroups]);

  // info 删除分组
  const handleDelete = useCallback(
    async (groupId: string) => {
      AntdModal.confirm({
        title: '确认删除分组',
        content: '删除分组不会删除其中的知识库，仅解除分组关联。',
        okText: '确认删除',
        cancelText: '取消',
        getContainer: () =>
          containerId
            ? (document.querySelector(`#${containerId}`) as HTMLElement)
            : document.body,
        onOk: async () => {
          try {
            await deleteGroup({ data: { id: groupId } });
            success('分组已删除');
            if (selectedGroupId === groupId) {
              onSelectGroup(undefined);
            }
            loadGroups();
          } catch (err) {
            showError(`删除失败: ${String(err)}`);
          }
        },
      });
    },
    [
      deleteGroup,
      selectedGroupId,
      onSelectGroup,
      success,
      showError,
      loadGroups,
      containerId,
    ],
  );

  // info 在指定分组下新建知识库
  const handleCreateInGroup = useCallback(
    (groupId: string) => {
      onSetDefaultGroupId(groupId);
      onUpdateEditingItem(undefined);
      onUpdateModalOpen(true);
    },
    [onSetDefaultGroupId, onUpdateEditingItem, onUpdateModalOpen],
  );

  // info 构建分组右键菜单项
  const getGroupMenuItems = useCallback(
    (group: KnowledgeGroup) => [
      {
        key: 'rename',
        icon: <EditOutlined />,
        label: '重命名',
        onClick: () => {
          setRenameId(group.id);
          setRenameName(group.name);
          setRenameOpen(true);
        },
      },
      {
        key: 'delete',
        icon: <DeleteOutlined />,
        label: '删除分组',
        danger: true,
        onClick: () => handleDelete(group.id),
      },
      { type: 'divider' as const },
      {
        key: 'create',
        icon: <PlusOutlined />,
        label: '在此分组新建',
        onClick: () => handleCreateInGroup(group.id),
      },
    ],
    [handleDelete, handleCreateInGroup],
  );

  return (
    <NavContainer>
      <NavHeader>
        <NavTitle>分组</NavTitle>
        <Button
          type="text"
          size="small"
          icon={<PlusOutlined />}
          onClick={() => setCreateOpen(true)}
        />
      </NavHeader>

      <GroupList>
        {/* info "全部"选项 */}
        <GroupItem
          $active={!selectedGroupId}
          onClick={() => onSelectGroup(undefined)}
        >
          <GroupName>全部</GroupName>
          <GroupCount>{totalKnowledgeCount ?? groups.length}</GroupCount>
        </GroupItem>

        {loading ? (
          <LoadingWrapper>
            <Spin size="small" />
          </LoadingWrapper>
        ) : (
          groups.map((group) => (
            <Dropdown
              key={group.id}
              trigger={['contextMenu']}
              menu={{ items: getGroupMenuItems(group) }}
            >
              <GroupItem
                $active={selectedGroupId === group.id}
                onClick={() => onSelectGroup(group.id)}
              >
                <GroupName>{group.name}</GroupName>
                <GroupActions>
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenameId(group.id);
                      setRenameName(group.name);
                      setRenameOpen(true);
                    }}
                  />
                  <Button
                    type="text"
                    size="small"
                    icon={<DeleteOutlined />}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(group.id);
                    }}
                  />
                </GroupActions>
              </GroupItem>
            </Dropdown>
          ))
        )}
      </GroupList>

      {/* info 创建分组弹窗 */}
      <Modal
        getContainer={() => getAiWindowContainer()}
        title="新建分组"
        open={createOpen}
        onOk={handleCreate}
        onCancel={() => setCreateOpen(false)}
        confirmLoading={createLoading}
        okText="创建"
        cancelText="取消"
      >
        <Input
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          placeholder="输入分组名称"
          maxLength={20}
        />
      </Modal>

      {/* info 重命名分组弹窗 */}
      <Modal
        getContainer={() => getAiWindowContainer()}
        title="重命名分组"
        open={renameOpen}
        onOk={handleRename}
        onCancel={() => setRenameOpen(false)}
        confirmLoading={renameLoading}
        okText="确认"
        cancelText="取消"
      >
        <Input
          value={renameName}
          onChange={(e) => setRenameName(e.target.value)}
          placeholder="输入新名称"
          maxLength={20}
        />
      </Modal>
    </NavContainer>
  );
};

const NavContainer = styled.div`
  width: 180px;
  padding: 16px 12px;
  border-right: 1px solid ${Color.BorderColor};
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const NavHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const NavTitle = styled(Text)`
  font-size: ${FontSize.Small};
  font-weight: 600;
  color: ${Color.TextSecondary};
`;

const GroupList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const GroupItem = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  background: ${(props) =>
    props.$active ? 'rgba(0, 0, 0, 0.06)' : 'transparent'};
  transition: background 0.2s;

  &:hover {
    background: rgba(0, 0, 0, 0.04);
  }
`;

const GroupName = styled(Text)`
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const GroupActions = styled.div`
  display: flex;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.2s;

  ${GroupItem}:hover & {
    opacity: 1;
  }
`;

const GroupCount = styled(Text)`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

const LoadingWrapper = styled.div`
  display: flex;
  justify-content: center;
  padding: 12px 0;
`;
