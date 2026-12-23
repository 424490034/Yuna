// info 知识项表格行（选择 / 状态 / 进度 / 预览 / 删除）
import { Checkbox, Popconfirm, Tag, Tooltip } from 'antd';
import { DeleteOutlined, EyeOutlined, FileTextOutlined } from '@ant-design/icons';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import type { KnowledgeItem, KnowledgeJobProgress } from '../../../apis/knowledgeTypes';
import { ITEM_STATUS_DISPLAY, ITEM_TYPE_LABEL } from './knowledgeUi';
import { KnowledgeItemProgress } from './KnowledgeItemProgress';

/** 行入参 */
interface KnowledgeItemRowProps {
  /** 知识项 */
  item: KnowledgeItem;
  /** 是否选中 */
  selected: boolean;
  /** 是否展开 */
  expanded: boolean;
  /** 当前进度 */
  progress?: KnowledgeJobProgress;
  /** 切换选中 */
  onSelect: (itemId: string, checked: boolean) => void;
  /** 切换展开 */
  onToggle: (itemId: string) => void;
  /** 删除 */
  onDelete: (itemId: string) => void;
  /** 预览 */
  onPreview: (item: KnowledgeItem) => void;
}

/** 知识项表格行 */
export function KnowledgeItemRow(props: KnowledgeItemRowProps) {
  const { item, selected, expanded, progress, onSelect, onToggle, onDelete, onPreview } = props;
  const status = ITEM_STATUS_DISPLAY[item.status];

  return (
    <div className={`ref-kb-item-row ${expanded ? 'is-expanded' : ''}`}>
      <div className="ref-kb-item-main" onClick={() => onToggle(item.id)}>
        <span className="ref-kb-item-check" onClick={(event) => event.stopPropagation()}>
          <Checkbox
            checked={selected}
            onChange={(event) => onSelect(item.id, event.target.checked)}
          />
        </span>
        <span className="ref-kb-item-icon">
          <FileTextOutlined />
        </span>
        <span className="ref-kb-item-info">
          <span className="ref-kb-item-name">{item.name}</span>
          <span className="ref-kb-item-path">{item.path}</span>
        </span>
        <span className="ref-kb-item-meta">
          <span className={`ref-kb-status ${status.className}`}>{status.label}</span>
          <span className="ref-kb-item-type">{ITEM_TYPE_LABEL[item.type] ?? item.type}</span>
          <span className="ref-kb-muted">{item.chunkCount} 个分块</span>
          {item.error ? (
            <Tooltip title={item.error}>
              <Tag color="error">错误</Tag>
            </Tooltip>
          ) : null}
        </span>
        <span className="ref-kb-item-actions" onClick={(event) => event.stopPropagation()}>
          <button type="button" aria-label="预览" onClick={() => onPreview(item)}>
            <EyeOutlined />
          </button>
          <Popconfirm
            title="确认删除该知识项？"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            getPopupContainer={getYunaRootPopupContainer}
            onConfirm={() => onDelete(item.id)}
          >
            <button type="button" aria-label="删除">
              <DeleteOutlined />
            </button>
          </Popconfirm>
        </span>
      </div>
      {progress ? <KnowledgeItemProgress progress={progress} /> : null}
    </div>
  );
}
