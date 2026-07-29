import { useCallback, useState, type JSX } from 'react';
import { Modal, message } from 'antd';
import { useWindowWrapperConfigContext } from '../../providers/windowWrapperConfig';
import {
  PopupWrapper,
  PreviewArea,
  PreviewTitle,
  PreviewContent,
  SelectWrapper,
  SelectLabel,
  StyledSelect,
} from './styles';

// info 知识库选项
interface KnowledgeBaseOption {
  // info 知识库 ID
  id: string;
  // info 知识库名称
  name: string;
}

// info 保存到知识库弹窗 Props
interface SaveToKnowledgePopupProps {
  // info 是否可见
  visible: boolean;
  // info 要保存的内容
  content: string;
  // info 知识库列表
  knowledgeBases: KnowledgeBaseOption[];
  // info 关闭回调
  onClose: () => void;
  // info 保存回调，返回 Promise 以支持 loading 状态
  onSave: (knowledgeBaseId: string) => Promise<void> | void;
  // info 当前选中的知识库 ID（可选，用于外部控制）
  selectedKnowledgeBaseId?: string;
}

// info 保存到知识库弹窗
// info 允许用户在聊天/笔记页面中将内容保存到知识库
export function SaveToKnowledgePopup(props: SaveToKnowledgePopupProps): JSX.Element {
  const {
    visible,
    content,
    knowledgeBases,
    onClose,
    onSave,
    selectedKnowledgeBaseId: externalSelectedId,
  } = props;

  // info 当前窗口容器 ID
  const { containerId } = useWindowWrapperConfigContext();

  // info 内部选中的知识库 ID
  const [selectedId, setSelectedId] = useState<string>('');
  // info 保存中 loading 状态
  const [saving, setSaving] = useState(false);

  // info 确定使用的知识库 ID（优先使用外部传入的）
  const currentSelectedId = externalSelectedId ?? selectedId;

  // info 处理保存
  const handleSave = useCallback(async () => {
    if (!currentSelectedId) return;

    setSaving(true);
    try {
      await onSave(currentSelectedId);
      onClose();
    } catch {
      message.error('保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  }, [currentSelectedId, onSave, onClose]);

  // info 处理取消
  const handleCancel = useCallback(() => {
    if (saving) return;
    onClose();
  }, [saving, onClose]);

  // info 知识库选择下拉选项
  const selectOptions = knowledgeBases.map((kb) => ({
    value: kb.id,
    label: kb.name,
  }));

  return (
    <Modal
      title="保存到知识库"
      open={visible}
      onOk={handleSave}
      onCancel={handleCancel}
      confirmLoading={saving}
      okText="保存"
      cancelText="取消"
      okButtonProps={{ disabled: !currentSelectedId }}
      getContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
      centered
    >
      <PopupWrapper>
        {/* 知识库选择器 */}
        <SelectWrapper>
          <SelectLabel>{'选择知识库'}</SelectLabel>
          <StyledSelect
            value={currentSelectedId || undefined}
            placeholder="请选择知识库"
            onChange={(value) => setSelectedId(value as string)}
            options={selectOptions}
            allowClear
          />
        </SelectWrapper>

        {/* 内容预览区域 */}
        <PreviewArea>
          <PreviewTitle>{'内容预览'}</PreviewTitle>
          <PreviewContent>{content}</PreviewContent>
        </PreviewArea>
      </PopupWrapper>
    </Modal>
  );
}