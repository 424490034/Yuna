// info 添加 URL/笔记知识项弹窗（含冲突检测和文件拖拽上传）
import React, { useCallback, useMemo, useState } from 'react';
import { Form, Input, TextArea, Select } from '../../../../../components/Form';
import {
  useAIKnowledgeItemAdd,
  useAIKnowledgeItemAddFile,
  useAIKnowledgeConflictDetect,
} from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { ConflictModal } from './ConflictModal';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import { getDroppedFilePath } from '../utils/fileDrop';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

type ItemAddModalProps = {
  baseId: number;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
};

// info 拖拽放置区容器
const DropZone = styled.div<{ $isDragOver: boolean }>`
  border: 2px dashed
    ${({ $isDragOver }) => ($isDragOver ? Color.Primary : Color.BorderColor)};
  border-radius: 8px;
  padding: 20px;
  text-align: center;
  cursor: pointer;
  transition: all 0.3s ease;
  background: ${({ $isDragOver }) => ($isDragOver ? Color.PrimaryLight : 'transparent')};
  margin-bottom: 16px;
  user-select: none;
`;

// info 拖拽区域图标
const DropZoneIcon = styled.div`
  font-size: 28px;
  margin-bottom: 8px;
`;

// info 拖拽区域提示文字
const DropZoneText = styled.div<{ $isDragOver: boolean }>`
  font-size: ${FontSize.Medium};
  color: ${({ $isDragOver }) => ($isDragOver ? Color.Primary : Color.TextSecondary)};
  font-weight: ${FontWeight.Medium};
`;

// info 已拖拽文件信息
const FileInfo = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin-top: 8px;
`;

export const ItemAddModal = ({
  baseId,
  open,
  onClose,
  onSuccess,
}: ItemAddModalProps) => {
  const [, itemAdd] = useAIKnowledgeItemAdd();
  const [, itemAddFile] = useAIKnowledgeItemAddFile();
  const [, detectConflict] = useAIKnowledgeConflictDetect();
  const { success, error: showError } = useMessage();

  const [loading, setLoading] = useState(false);
  const [source, setSource] = useState<'url' | 'note'>('url');
  const [form] = Form.useForm();

  // info 拖拽状态
  const [isDragOver, setIsDragOver] = useState(false);
  const [droppedFileName, setDroppedFileName] = useState<string | null>(null);
  // info 拖拽文件的绝对路径（走真实文件通道）
  const [droppedFilePath, setDroppedFilePath] = useState<string | null>(null);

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

  // info 允许的文件扩展名列表（与后端知识库白名单一致）
  const ALLOWED_EXTENSIONS = useMemo(
    () => ['.md', '.txt', '.pdf', '.docx', '.csv', '.xlsx'],
    [],
  );
  // info 最大文件大小限制（50MB，与后端一致）
  const MAX_FILE_SIZE = 50 * 1024 * 1024;

  // info 拖拽进入放置区
  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  // info 拖拽在放置区上方移动
  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // info 拖拽离开放置区
  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  // info 文件放置处理：校验类型与大小，解析真实文件路径
  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      const files = e.dataTransfer.files;
      if (files.length === 0) return;

      const file = files[0];
      const fileName = file.name;

      // info 校验文件类型
      const fileExt = fileName.toLowerCase().slice(fileName.lastIndexOf('.'));
      if (!ALLOWED_EXTENSIONS.includes(fileExt)) {
        showError('不支持的文件类型，支持的类型：md, txt, pdf, docx, csv, xlsx');
        return;
      }

      // info 校验文件大小
      if (file.size > MAX_FILE_SIZE) {
        showError('文件大小超过限制，最大支持 50MB');
        return;
      }

      // info 解析真实文件路径（webUtils.getPathForFile / File.path）
      const absolutePath = getDroppedFilePath(file);
      if (!absolutePath) {
        showError('无法获取文件路径，请重试或改用其他方式添加');
        return;
      }

      // info 提取文件名（不含扩展名）作为知识项名称
      const nameWithoutExt = fileName.replace(/\.[^/.]+$/, '');
      setDroppedFileName(fileName);
      setDroppedFilePath(absolutePath);
      form.setFieldsValue({ name: nameWithoutExt });
    },
    [form, showError, ALLOWED_EXTENSIONS, MAX_FILE_SIZE],
  );

  const handleFinish = useCallback(
    async (values: { name: string; url?: string; noteContent?: string }) => {
      setLoading(true);
      try {
        // info 拖拽文件：走真实文件通道（复制到 source 目录并建项索引）
        if (droppedFilePath) {
          await itemAddFile({
            data: { baseId, name: values.name, filePath: droppedFilePath },
          });
          success('添加成功');
          form.resetFields();
          setDroppedFileName(null);
          setDroppedFilePath(null);
          onSuccess();
          return;
        }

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
        setDroppedFileName(null);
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
      droppedFilePath,
      itemAdd,
      itemAddFile,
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
      setDroppedFileName(null);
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

  // info 弹窗关闭时重置拖拽状态
  const handleClose = useCallback(() => {
    setDroppedFileName(null);
    setDroppedFilePath(null);
    setIsDragOver(false);
    onClose();
  }, [onClose]);

  return (
    <>
      <Modal
        getContainer={() => getAiWindowContainer()}
        title="添加知识项"
        open={open}
        onCancel={handleClose}
        footer={null}
        destroyOnHidden
        zIndex={16000}
      >
        {/* info 文件拖拽放置区域 */}
        <DropZone
          $isDragOver={isDragOver}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          role="button"
          tabIndex={0}
        >
          <DropZoneIcon>{isDragOver ? '📂' : '📄'}</DropZoneIcon>
          <DropZoneText $isDragOver={isDragOver}>
            {isDragOver
              ? '释放文件以导入知识库'
              : '拖拽文件到此处导入知识库（自动读取文件内容）'}
          </DropZoneText>
          {droppedFileName && (
            <FileInfo>已选择文件: {droppedFileName}</FileInfo>
          )}
        </DropZone>

        <Form
          layout="vertical"
          onFinish={handleFinish}
          shouldShowFooter
          submitProps={{ loading }}
          cancelProps={{
            onClick: handleClose,
            loading,
          }}
          form={form}
        >
          {/* info 来源类型选择（拖拽文件时隐藏，走真实文件通道） */}
          {!droppedFileName && (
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
          )}

          {/* info 名称 */}
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input maxLength={50} placeholder="知识项名称" />
          </Form.Item>

          {/* info URL 输入（拖拽文件时隐藏） */}
          {!droppedFileName && source === 'url' && (
            <Form.Item
              label="URL 地址"
              name="url"
              rules={[{ required: true, message: '请输入 URL 地址' }]}
            >
              <Input placeholder="https://example.com" />
            </Form.Item>
          )}

          {/* info 笔记内容（拖拽文件时隐藏） */}
          {!droppedFileName && source === 'note' && (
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
