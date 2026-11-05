// info 知识库卡片列表（含右键移动分组与行内操作）
import { useCallback } from 'react';
import { Button, Dropdown, Empty, Spin, Tag } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  FolderOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import type { KnowledgeBaseModel, KnowledgeGroup } from '../../../apis/knowledgeTypes';
import { SEARCH_MODE_LABEL } from './knowledgeUi';

/** 列表入参 */
interface KnowledgeListProps {
  /** 列表数据 */
  list: KnowledgeBaseModel[];
  /** 加载中 */
  loading: boolean;
  /** 分组列表 */
  groups: KnowledgeGroup[];
  /** 查看详情 */
  onOpenDetail: (baseId: number) => void;
  /** 编辑 */
  onEdit: (base: KnowledgeBaseModel) => void;
  /** 删除 */
  onDelete: (base: KnowledgeBaseModel) => void;
  /** 移动到分组 */
  onMoveToGroup: (baseId: number, groupId?: string) => void;
  /** 新建 */
  onCreate: () => void;
}

/** 知识库卡片列表 */
export function KnowledgeList(props: KnowledgeListProps) {
  const { list, loading, groups, onOpenDetail, onEdit, onDelete, onMoveToGroup, onCreate } = props;

  /** 构建移动分组菜单 */
  const buildMenu = useCallback(
    (base: KnowledgeBaseModel) => ({
      items: [
        {
          key: 'move-none',
          icon: <FolderOutlined />,
          label: '未分组',
          onClick: () => onMoveToGroup(base.id, undefined),
        },
        ...groups.map((group) => ({
          key: `move-${group.id}`,
          icon: <FolderOutlined />,
          label: group.name,
          onClick: () => onMoveToGroup(base.id, group.id),
        })),
      ],
    }),
    [groups, onMoveToGroup],
  );

  if (!loading && list.length === 0) {
    return (
      <div className="ref-kb-empty">
        <Empty description="暂无知识库" image={Empty.PRESENTED_IMAGE_SIMPLE}>
          <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
            新建知识库
          </Button>
        </Empty>
      </div>
    );
  }

  return (
    <Spin spinning={loading}>
      <div className="ref-kb-card-list">
        {list.map((base) => (
          <Dropdown key={base.id} trigger={['contextMenu']} menu={buildMenu(base)}>
          <div className="ref-kb-card">
            <div className="ref-kb-card-head">
              <div className="ref-kb-card-title">{base.name}</div>
              <div className="ref-kb-card-actions">
                <Button size="small" onClick={() => onOpenDetail(base.id)}>
                  查看详情
                </Button>
                <Button size="small" onClick={() => onEdit(base)}>
                  编辑
                </Button>
                <Button size="small" danger onClick={() => onDelete(base)}>
                  删除
                </Button>
              </div>
            </div>
            {base.description ? <p className="ref-kb-card-desc">{base.description}</p> : null}
            <div className="ref-kb-card-path">
              <span className="ref-kb-card-path-label">根目录</span>
              <span className="ref-kb-card-path-value">{base.rootPath}</span>
            </div>
            <div className="ref-kb-card-tags">
              <Tag>分块 {base.chunkSize} / 重叠 {base.chunkOverlap}</Tag>
              <Tag>{SEARCH_MODE_LABEL[base.searchMode]}</Tag>
              <Tag>阈值 {base.threshold}</Tag>
              <Tag>返回 {base.documentCount} 条</Tag>
            </div>
            <div className="ref-kb-card-icons">
              <EditOutlined role="button" aria-label="编辑知识库" onClick={() => onEdit(base)} />
              <DeleteOutlined role="button" aria-label="删除知识库" onClick={() => onDelete(base)} />
            </div>
          </div>
          </Dropdown>
        ))}
      </div>
    </Spin>
  );
}
