// info 来源冲突解决弹窗
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Radio, Button, Tag, Typography } from 'antd';
import {
  useAIKnowledgeConflictDetect,
  type ConflictDetectResult,
} from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { Color } from '../../../../../styles/Color';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

const { Text } = Typography;

type ConflictItem = {
  name: string;
  sourceType: 'url' | 'note';
  strategy: 'rename' | 'detect' | 'replace';
};

type ConflictModalProps = {
  baseId: number;
  items: ConflictItem[];
  open: boolean;
  onClose: () => void;
  onResolved: (result: ConflictDetectResult['resolved']) => void;
};

export const ConflictModal = ({
  baseId,
  items,
  open,
  onClose,
  onResolved,
}: ConflictModalProps) => {
  const [, detectConflict] = useAIKnowledgeConflictDetect();
  const { error: showError } = useMessage();

  const [loading, setLoading] = useState(false);
  const [strategies, setStrategies] = useState<
    Record<number, 'rename' | 'replace' | 'skip'>
  >({});

  // info 初始化策略
  const initStrategies = useMemo(() => {
    const map: Record<number, 'rename' | 'replace' | 'skip'> = {};
    items.forEach((item, index) => {
      map[index] = item.strategy === 'detect' ? 'skip' : item.strategy;
    });
    return map;
  }, [items]);

  // info 处理冲突解决
  const handleResolve = useCallback(async () => {
    setLoading(true);
    try {
      const result = await detectConflict({
        data: {
          baseId,
          items: items.map((item, index) => ({
            name: item.name,
            sourceType: item.sourceType,
            strategy:
              strategies[index] === 'skip' ? 'detect' : strategies[index],
          })),
        },
      });
      if (result?.data) {
        onResolved(result.data.resolved);
      }
      onClose();
    } catch (err) {
      showError(`冲突处理失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [
    baseId,
    items,
    strategies,
    detectConflict,
    onResolved,
    onClose,
    showError,
  ]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="来源冲突检测"
      open={open}
      onCancel={onClose}
      footer={
        <Button type="primary" loading={loading} onClick={handleResolve}>
          确认处理
        </Button>
      }
    >
      <ConflictList>
        {items.map((item, index) => (
          <ConflictRow key={index}>
            <ConflictInfo>
              <Text strong>{item.name}</Text>
              <Tag>{item.sourceType === 'url' ? 'URL' : '笔记'}</Tag>
            </ConflictInfo>
            <Radio.Group
              value={strategies[index] || initStrategies[index]}
              onChange={(e) =>
                setStrategies((prev) => ({
                  ...prev,
                  [index]: e.target.value,
                }))
              }
              size="small"
            >
              <Radio.Button value="rename">自动重命名</Radio.Button>
              <Radio.Button value="replace">替换</Radio.Button>
              <Radio.Button value="skip">跳过</Radio.Button>
            </Radio.Group>
          </ConflictRow>
        ))}
      </ConflictList>
    </Modal>
  );
};

const ConflictList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

const ConflictRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
`;

const ConflictInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;
