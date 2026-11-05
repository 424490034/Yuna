// info 知识项来源冲突处理弹窗
import { useCallback, useEffect, useState } from 'react';
import { Radio, Tag, message } from 'antd';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import { useKnowledgeConflictDetect } from '../../../apis/knowledgeItem';
import type {
  KnowledgeConflictDetectResult,
  KnowledgeConflictItem,
} from '../../../apis/knowledgeTypes';

/** 冲突处理策略 */
type ResolveStrategy = 'rename' | 'replace' | 'skip';

/** 冲突弹窗入参 */
interface KnowledgeConflictDialogProps {
  /** 知识库 ID */
  baseId: number;
  /** 冲突项 */
  items: KnowledgeConflictItem[];
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 处理完成 */
  onResolved: (result: KnowledgeConflictDetectResult['resolved']) => void;
}

/** 冲突处理弹窗 */
export function KnowledgeConflictDialog(props: KnowledgeConflictDialogProps) {
  const { baseId, items, open, onClose, onResolved } = props;
  const [strategies, setStrategies] = useState<Record<number, ResolveStrategy>>({});
  const [loading, setLoading] = useState(false);
  const [, detectConflict] = useKnowledgeConflictDetect();

  useEffect(() => {
    if (!open) return;
    const initial: Record<number, ResolveStrategy> = {};
    items.forEach((item, index) => {
      initial[index] = item.strategy === 'detect' ? 'skip' : item.strategy;
    });
    setStrategies(initial);
  }, [items, open]);

  /** 提交冲突策略 */
  const submit = useCallback(async () => {
    setLoading(true);
    try {
      const result = await detectConflict({
        data: {
          baseId,
          items: items.map((item, index) => ({
            name: item.name,
            sourceType: item.sourceType,
            strategy: strategies[index] === 'skip' ? 'detect' : strategies[index],
          })),
        },
      });
      if (result?.data) onResolved(result.data.resolved);
      onClose();
    } catch {
      message.error('冲突处理失败');
    } finally {
      setLoading(false);
    }
  }, [baseId, detectConflict, items, onClose, onResolved, strategies]);

  return (
    <EditorThemeModal
      title="来源冲突检测"
      open={open}
      onCancel={onClose}
      onOk={() => void submit()}
      okText="确认处理"
      cancelText="取消"
      confirmLoading={loading}
      width={640}
    >
      <div className="ref-kb-conflict-list">
        {items.map((item, index) => (
          <div key={`${item.name}-${index}`} className="ref-kb-conflict-row">
            <div className="ref-kb-conflict-info">
              <strong>{item.name}</strong>
              <Tag>{item.sourceType === 'url' ? 'URL' : '笔记'}</Tag>
            </div>
            <Radio.Group
              size="small"
              value={strategies[index] ?? 'skip'}
              onChange={(event) =>
                setStrategies((prev) => ({ ...prev, [index]: event.target.value as ResolveStrategy }))
              }
            >
              <Radio.Button value="rename">自动重命名</Radio.Button>
              <Radio.Button value="replace">替换</Radio.Button>
              <Radio.Button value="skip">跳过</Radio.Button>
            </Radio.Group>
          </div>
        ))}
      </div>
    </EditorThemeModal>
  );
}
