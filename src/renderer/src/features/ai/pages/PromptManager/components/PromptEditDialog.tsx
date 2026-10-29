// info Prompt 编辑弹窗
// info 创建/编辑 Prompt 的表单弹窗

import React, { useState, useEffect, useCallback } from 'react';
import { Modal, Input } from 'antd';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import type { Prompt, PromptFormData } from '../types';

const { TextArea } = Input;

const FormContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

const FieldLabel = styled.div`
  font-size: 14px;
  font-weight: 500;
  color: #e0e0e0;
  margin-bottom: 4px;
`;

const StyledInput = styled(Input)`
  background: #2a2a2a;
  border-color: #444;
  color: #e0e0e0;
  &:hover, &:focus {
    border-color: #85ABFB;
    background: #2a2a2a;
  }
`;

const StyledTextArea = styled(TextArea)`
  background: #2a2a2a;
  border-color: #444;
  color: #e0e0e0;
  &:hover, &:focus {
    border-color: #85ABFB;
    background: #2a2a2a;
  }
`;

const CharCount = styled.div<{ $over?: boolean }>`
  text-align: right;
  font-size: 12px;
  color: ${(props) => (props.$over ? '#ff4d4f' : '#888')};
  margin-top: 4px;
`;

const TITLE_MAX = 256;
const CONTENT_MAX = 100000;

interface PromptEditDialogProps {
  open: boolean;
  prompt: Prompt | null;
  saving: boolean;
  onSave: (data: PromptFormData) => Promise<void>;
  onCancel: () => void;
}

export const PromptEditDialog: React.FC<PromptEditDialogProps> = ({
  open,
  prompt,
  saving,
  onSave,
  onCancel,
}) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const isEdit = !!prompt;

  useEffect(() => {
    if (open) {
      setTitle(prompt?.title ?? '');
      setContent(prompt?.content ?? '');
    }
  }, [open, prompt]);

  const trimmedTitle = title.trim();
  const canSave =
    trimmedTitle.length > 0 &&
    trimmedTitle.length <= TITLE_MAX &&
    content.length > 0 &&
    content.length <= CONTENT_MAX;

  const handleOk = useCallback(async () => {
    if (!canSave || saving) return;
    try {
      await onSave({ title: trimmedTitle, content });
    } catch {
      // info 父组件处理错误
    }
  }, [canSave, saving, onSave, trimmedTitle, content]);

  return (
    <Modal
      title={isEdit ? '编辑 Prompt' : '添加 Prompt'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      okText="确认"
      cancelText="取消"
      okButtonProps={{ disabled: !canSave || saving }}
      width={640}
      destroyOnHidden
      getContainer={() => getAiWindowContainer()}
    >
      <FormContainer>
        <div>
          <FieldLabel>标题</FieldLabel>
          <StyledInput
            placeholder="输入 Prompt 标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={TITLE_MAX}
          />
          <CharCount $over={trimmedTitle.length > TITLE_MAX}>
            {title.length} / {TITLE_MAX}
          </CharCount>
        </div>
        <div>
          <FieldLabel>内容</FieldLabel>
          <StyledTextArea
            placeholder="输入 Prompt 内容，支持 ${variable} 变量占位符"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={10}
            maxLength={CONTENT_MAX}
          />
          <CharCount $over={content.length > CONTENT_MAX}>
            {content.length} / {CONTENT_MAX}
          </CharCount>
        </div>
      </FormContainer>
    </Modal>
  );
};