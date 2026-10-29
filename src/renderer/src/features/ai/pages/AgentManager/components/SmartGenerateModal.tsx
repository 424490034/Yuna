// info 智能生成弹框 — 用户描述自然语言需求 → AI 生成子智能体配置并回填表单
import React, { useState, useCallback } from 'react';
import { Input } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import { useMessage } from '../../../../../hooks/useMessage';
import { useSubagentGenerate } from '../../../../../apis/aiRuntime/subagent';
import type { SubagentGenerateResult } from '../../../../../apis/aiRuntime/subagent';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

const { TextArea } = Input;

// info 表单滚动容器
const ScrollForm = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定按钮栏
const FooterBar = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
  margin-top: 16px;
  flex-shrink: 0;
`;

// info 提示文字
const Hint = styled.p`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  margin: 4px 0 0;
  line-height: 1.4;
`;

interface SmartGenerateModalProps {
  open: boolean;
  onClose: () => void;
  onGenerated: (result: SubagentGenerateResult) => void;
}

export const SmartGenerateModal: React.FC<SmartGenerateModalProps> = ({
  open,
  onClose,
  onGenerated,
}) => {
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  // info 用于断开 useRequest 的自动调用后手动触发
  const [, executeGen] = useSubagentGenerate();
  const { success, error: errorToast } = useMessage();

  // info 智能生成 — 调用后端 AI 生成配置
  const handleGenerate = useCallback(async () => {
    const trimmed = description.trim();
    if (!trimmed) {
      errorToast('请先输入子智能体的需求描述');
      return;
    }

    setLoading(true);
    try {
      const response = await executeGen({ data: { description: trimmed } });
      const body = response?.data?.data;
      if (body?.success && body?.result) {
        onGenerated(body.result);
        onClose();
        success('智能生成成功，请检查并完善表单');
      } else {
        errorToast(body?.error || '生成失败，请调整描述后重试');
      }
    } catch (err) {
      errorToast(
        `请求失败: ${err instanceof Error ? err.message : '未知错误'}`,
      );
    } finally {
      setLoading(false);
    }
  }, [description, executeGen, onGenerated, onClose, success, errorToast]);

  // info 弹框关闭时重置输入
  const handleClose = useCallback(() => {
    setDescription('');
    onClose();
  }, [onClose]);

  return (
    <Modal
      title="智能生成子智能体"
      open={open}
      onCancel={handleClose}
      footer={false}
      width={600}
      zIndex={10005}
      getContainer={() => getAiWindowContainer()}
    >
      <ScrollForm>
        <TextArea
          rows={5}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="请描述这个智能体应该做什么、什么时候应该用等等，尽量描述全面来获取更好的结果"
          disabled={loading}
        />
        <Hint>
          输入越详细，生成的配置越精准。建议描述：角色定位、核心职责、使用场景、工作流程等
        </Hint>
        <Hint data-testid="legacy-subagent-generate-hint">
          生成结果回填后仍保存到 yuna 设置；生成能力本身暂走旧 /ai/subagent/generate 路由
        </Hint>
      </ScrollForm>
      <FooterBar>
        <div style={{ flex: 1 }} />
        <Button onClick={handleClose} disabled={loading}>
          取消
        </Button>
        <Button
          type="primary"
          icon={<ThunderboltOutlined />}
          onClick={handleGenerate}
          loading={loading}
        >
          {loading ? '生成中...' : '智能生成'}
        </Button>
      </FooterBar>
    </Modal>
  );
};
