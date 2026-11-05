// info 添加知识项（文件拖拽 / URL / 笔记 + 冲突处理）
import { useCallback, useState } from 'react';
import { Button, Form, Input, Select, message } from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import { EditorThemeModal } from '../../../components/common/editorThemeModal.styles';
import {
  useKnowledgeConflictDetect,
  useKnowledgeItemAdd,
  useKnowledgeItemAddFile,
} from '../../../apis/knowledgeItem';
import type {
  KnowledgeConflictDetectResult,
  KnowledgeConflictItem,
  KnowledgeItemSourceType,
} from '../../../apis/knowledgeTypes';
import { KnowledgeConflictDialog } from './KnowledgeConflictDialog';
import {
  KNOWLEDGE_ALLOWED_EXTENSIONS,
  KNOWLEDGE_MAX_FILE_SIZE,
  resolveDroppedFilePath,
} from './knowledgeUi';

/** 表单值 */
interface ItemAddFormValues {
  name: string;
  url?: string;
  noteContent?: string;
}

/** 添加弹窗入参 */
interface KnowledgeItemAddDialogProps {
  /** 知识库 ID */
  baseId: number;
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 添加成功 */
  onSuccess: () => void;
}

/** 添加知识项弹窗 */
export function KnowledgeItemAddDialog(props: KnowledgeItemAddDialogProps) {
  const { baseId, open, onClose, onSuccess } = props;
  const [form] = Form.useForm<ItemAddFormValues>();
  const [source, setSource] = useState<Exclude<KnowledgeItemSourceType, 'file' | 'directory'>>('url');
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [conflictItems, setConflictItems] = useState<KnowledgeConflictItem[]>([]);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [pendingValues, setPendingValues] = useState<ItemAddFormValues | null>(null);
  const [, addItem] = useKnowledgeItemAdd();
  const [, addFile] = useKnowledgeItemAddFile();
  const [, detectConflict] = useKnowledgeConflictDetect();

  /** 重置并关闭 */
  const close = useCallback(() => {
    form.resetFields();
    setFileName(null);
    setFilePath(null);
    setDragging(false);
    setPendingValues(null);
    onClose();
  }, [form, onClose]);

  /** 处理文件拖拽 */
  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (!file) return;
      const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));
      if (!KNOWLEDGE_ALLOWED_EXTENSIONS.includes(ext)) {
        message.error('不支持的文件类型，仅支持 md/txt/pdf/docx/csv/xlsx');
        return;
      }
      if (file.size > KNOWLEDGE_MAX_FILE_SIZE) {
        message.error('文件大小超过 50MB 限制');
        return;
      }
      const path = resolveDroppedFilePath(file);
      if (!path) {
        message.error('无法获取文件路径，请改用其他方式添加');
        return;
      }
      setFileName(file.name);
      setFilePath(path);
      form.setFieldValue('name', file.name.replace(/\.[^.]+$/, ''));
    },
    [form],
  );

  /** 保存普通知识项 */
  const saveItem = useCallback(
    async (values: ItemAddFormValues): Promise<void> => {
      await addItem({
        data: {
          baseId,
          source,
          name: values.name,
          url: values.url,
          noteContent: values.noteContent,
        },
      });
      message.success('添加成功');
      onSuccess();
    },
    [addItem, baseId, onSuccess, source],
  );

  /** 提交表单 */
  const submit = useCallback(async () => {
    const values = await form.validateFields();
    setLoading(true);
    try {
      if (filePath) {
        await addFile({ data: { baseId, name: values.name, filePath } });
        message.success('文件导入成功');
        close();
        onSuccess();
        return;
      }
      const conflict = await detectConflict({
        data: {
          baseId,
          items: [{ name: values.name, sourceType: source, strategy: 'detect' }],
        },
      });
      const conflicts = conflict?.data?.conflicts ?? [];
      if (conflicts.length > 0) {
        setPendingValues(values);
        setConflictItems(conflicts);
        setConflictOpen(true);
        return;
      }
      await saveItem(values);
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) {
        message.error('添加失败');
      }
    } finally {
      setLoading(false);
    }
  }, [addFile, baseId, close, detectConflict, filePath, form, onSuccess, saveItem, source]);

  /** 冲突处理完成后继续添加 */
  const handleResolved = useCallback(
    async (_resolved: KnowledgeConflictDetectResult['resolved']) => {
      if (!pendingValues) return;
      try {
        await saveItem(pendingValues);
      } catch {
        message.error('添加失败');
      }
    },
    [pendingValues, saveItem],
  );

  return (
    <>
      <EditorThemeModal
        title="添加知识项"
        open={open}
        onCancel={close}
        footer={
          <div className="ref-kb-modal-footer">
            <Button onClick={close}>取消</Button>
            <Button type="primary" loading={loading} onClick={() => void submit()}>
              添加
            </Button>
          </div>
        }
        width={600}
      >
        <div
          className={`ref-kb-drop-zone ${dragging ? 'is-dragging' : ''}`}
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          role="button"
          tabIndex={0}
        >
          <InboxOutlined className="ref-kb-drop-icon" />
          <div>{dragging ? '释放文件以导入知识库' : '拖拽文件到此处导入知识库'}</div>
          {fileName ? <div className="ref-kb-form-hint">已选择文件：{fileName}</div> : null}
        </div>

        <Form form={form} layout="vertical">
          {!fileName ? (
            <Form.Item label="来源类型">
              <Select
                value={source}
                onChange={(value) => setSource(value)}
                options={[
                  { label: 'URL 网页', value: 'url' },
                  { label: '文本笔记', value: 'note' },
                ]}
              />
            </Form.Item>
          ) : null}
          <Form.Item label="名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
            <Input maxLength={50} placeholder="知识项名称" />
          </Form.Item>
          {!fileName && source === 'url' ? (
            <Form.Item label="URL 地址" name="url" rules={[{ required: true, message: '请输入 URL 地址' }]}>
              <Input placeholder="https://example.com" />
            </Form.Item>
          ) : null}
          {!fileName && source === 'note' ? (
            <Form.Item label="笔记内容" name="noteContent" rules={[{ required: true, message: '请输入笔记内容' }]}>
              <Input.TextArea rows={6} maxLength={10000} placeholder="输入笔记内容..." />
            </Form.Item>
          ) : null}
        </Form>
      </EditorThemeModal>

      <KnowledgeConflictDialog
        baseId={baseId}
        items={conflictItems}
        open={conflictOpen}
        onClose={() => {
          setConflictOpen(false);
          setPendingValues(null);
        }}
        onResolved={(resolved) => void handleResolved(resolved)}
      />
    </>
  );
}
