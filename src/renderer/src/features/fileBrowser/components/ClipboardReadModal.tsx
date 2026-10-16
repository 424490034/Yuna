/**
 * 文件共享浏览器 — 远端剪贴板内容展示弹窗（本地写入失败时的降级方案）
 */
import React from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../styles/FontSize';

type ClipboardReadModalProps = {
  /** 是否显示弹窗 */
  open: boolean;
  /** 展示的文本内容 */
  content: string;
  /** 只读文本框引用（用于手动选中文本） */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 关闭回调 */
  onClose: () => void;
  /** 复制到剪贴板回调 */
  onCopy: () => void;
};

export const ClipboardReadModal: React.FC<ClipboardReadModalProps> = ({
  open,
  content,
  textareaRef,
  onClose,
  onCopy,
}) => (
  <Modal
    title="远端剪贴板内容"
    open={open}
    onCancel={onClose}
    onOk={onCopy}
    okText="复制到剪贴板"
    cancelText="关闭"
    destroyOnClose
  >
    <ClipboardTextArea ref={textareaRef} readOnly value={content} />
  </Modal>
);

/** 剪贴板文本只读展示框 */
const ClipboardTextArea = styled.textarea`
  width: 100%;
  min-height: 120px;
  padding: 8px;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  resize: vertical;
  font-family: monospace;
  font-size: ${FontSize.Medium};
  box-sizing: border-box;
`;
