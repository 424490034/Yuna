// info 添加 URL/笔记知识项弹窗（含冲突检测）
import React, { useCallback, useState } from 'react';
import { Form, Input, TextArea, Select } from '../../../../../components/Form';
import {
  useAIKnowledgeItemAdd,
  useAIKnowledgeConflictDetect,
} from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { ConflictModal } from './ConflictModal';
import { Modal } from '../../../../../components/Modal';

type ItemAddModalProps = {
  baseId: number;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
};

export const ItemAddModal = ({
  baseId,
  open,
  onClose,
  onSuccess,
}: ItemAddModalProps) => {
  const [, itemAdd] = useAIKnowledgeItemAdd();
  const [, detectConflict] = useAIKnowledgeConflictDetect();
  const { success, error: showError } = useMessage('ai-content-wrapper');

  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<'url' | 'note'>('url');
  const [form] = Form.useForm();

  // info 冲突检测状态
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [pendingItem, setPendingItem] = useState<{
    name: string;
    url?: string;
    noteContent?: string;
  } | null>(null);

  // info 冲突检测结果
  const [conflictItems, setConflictItems] = useState<
    Array<{
      name: string;
      sourceType: 'url' | 'note';
      strategy: 'rename' | 'detect' | 'replace';
    }>
  >([]);

  const handleFinish = useCallback(
    async (values: { name: string; url?: string; noteContent?: string }) => {
      setLoading(true);
      try {
        // info 先检测冲突
        const conflictResult = await detectConflict({
          data: {
            baseId,
            items: [
              {
                name: values.name,
                sourceType: source,
                strategy: 'detect',
              },
            ],
          },
        });

        if (conflictResult?.data?.conflicts?.length > 0) {
          // info 有冲突，保存待添加项并打开冲突弹窗
          setPendingItem(values);
          setConflictItems(
            conflictResult.data.conflicts.map((c) => ({
              name: c.existingName,
              sourceType: source,
              strategy: 'rename' as const,
            })),
          );
          setConflictModalOpen(true);
          return;
        }

        // info 无冲突，直接添加
        await itemAdd({
          data: {
            baseId,
            source,
            name: values.name,
            url: values.url,
            noteContent: values.noteContent,
          },
        });
        success('添加成功');
        form.resetFields();
        onSuccess();
      } catch (err) {
        showError(`添加失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [
      baseId,
      source,
      itemAdd,
      detectConflict,
      success,
      showError,
      form,
      onSuccess,
    ],
  );

  // info 冲突解决后回调
  const handleConflictResolved = useCallback(async () => {
    if (!pendingItem) return;
    setLoading(true);
    try {
      await itemAdd({
        data: {
          baseId,
          source,
          name: pendingItem.name,
          url: pendingItem.url,
          noteContent: pendingItem.noteContent,
        },
      });
      success('添加成功');
      form.resetFields();
      setPendingItem(null);
      onSuccess();
    } catch (err) {
      showError(`添加失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [
    baseId,
    source,
    pendingItem,
    itemAdd,
    success,
    form,
    onSuccess,
    showError,
  ]);

  return (
    <>
      <Modal
        title="添加知识项"
        open={open}
        onCancel={onClose}
        footer={null}
        destroyOnClose
        getContainer={() => document.getElementById('ai-content-wrapper')!}
      >
        <Form
          layout="vertical"
          onFinish={handleFinish}
          shouldShowFooter
          submitProps={{ loading }}
          cancelProps={{
            onClick: onClose,
            loading,
          }}
          form={form}
        >
          {/* info 来源类型选择 */}
          <Form.Item label="来源类型">
            <Select
              value={source}
              onChange={(val) => setSource(val as 'url' | 'note')}
              options={[
                { label: 'URL 网页', value: 'url' },
                { label: '文本笔记', value: 'note' },
              ]}
            />
          </Form.Item>

          {/* info 名称 */}
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input maxLength={50} placeholder="知识项名称" />
          </Form.Item>

          {/* info URL 输入 */}
          {source === 'url' && (
            <Form.Item
              label="URL 地址"
              name="url"
              rules={[{ required: true, message: '请输入 URL 地址' }]}
            >
              <Input placeholder="https://example.com" />
            </Form.Item>
          )}

          {/* info 笔记内容 */}
          {source === 'note' && (
            <Form.Item
              label="笔记内容"
              name="noteContent"
              rules={[{ required: true, message: '请输入笔记内容' }]}
            >
              <TextArea
                rows={6}
                maxLength={10000}
                placeholder="输入笔记内容..."
              />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* info 冲突解决弹窗 */}
      <ConflictModal
        baseId={baseId}
        items={conflictItems}
        open={conflictModalOpen}
        onClose={() => {
          setConflictModalOpen(false);
          setPendingItem(null);
        }}
        onResolved={handleConflictResolved}
      />
    </>
  );
};
