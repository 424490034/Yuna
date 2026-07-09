/**
 * 文件共享浏览器 — 剪贴板文本写入模态框
 * 使用 antd Modal + Input.TextArea 替代原生实现
 */
import React, { useCallback, useState } from 'react';
import { Modal, Input, Button } from 'antd';
import { useWriteClipboard } from '../apis/fileShare';

type WriteClipboardModalProps = {
  /** 是否显示 */
  visible: boolean;
  /** 关闭回调 */
  onClose: () => void;
};

export const WriteClipboardModal: React.FC<WriteClipboardModalProps> = ({
  visible,
  onClose,
}) => {
  const [text, setText] = useState('');
  const [{ loading }, execute] = useWriteClipboard();

  /** 确认写入剪贴板 */
  const handleConfirm = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    try {
      await execute({ data: { text: trimmed } });
      setText('');
      onClose();
    } catch {
      // 由 useRequest 处理
    }
  }, [text, execute, onClose]);

  /** 取消操作 */
  const handleCancel = useCallback(() => {
    setText('');
    onClose();
  }, [onClose]);

  /** 键盘 Enter 触发确认 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleConfirm();
      }
    },
    [handleConfirm],
  );

  return (
    <Modal
      title="传递文本到远端剪贴板"
      open={visible}
      onCancel={handleCancel}
      footer={[
        <Button key="cancel" onClick={handleCancel}>
          取消
        </Button>,
        <Button
          key="confirm"
          type="primary"
          loading={loading}
          disabled={!text.trim()}
          onClick={handleConfirm}
        >
          {loading ? '写入中...' : '确定'}
        </Button>,
      ]}
      destroyOnClose
    >
      <div style={{ marginBottom: 8 }}>
        <label
          style={{
            display: 'block',
            fontSize: 14,
            marginBottom: 8,
          }}
        >
          传递文本:
        </label>
        <Input.TextArea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="请输入传递文本"
          autoFocus
          rows={4}
          onKeyDown={handleKeyDown}
        />
      </div>
    </Modal>
  );
};
