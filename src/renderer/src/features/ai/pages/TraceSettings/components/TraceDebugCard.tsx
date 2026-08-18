// info Trace 调试卡片 — 提供 topicId/traceId 输入 + 查看 + 清空按钮 + TracePane 渲染
// info 仅在 trace 启用时由父页面挂载（Q1 修复：移除恒为 true 的 isTraceEnabled 死逻辑 prop）
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Input, message } from 'antd';
import { EyeOutlined, DeleteOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { confirm } from '../../../../../components/confirm';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useCleanTraceData } from '../../../../../apis/systemGlobal/trace';
import { TracePane, type TracePanePayload } from './TracePane';

const Card = styled.div`
  display: flex;
  flex-direction: column;
  margin: 0 32px 12px;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  flex-shrink: 0;
  gap: 12px;
`;

const CardHeader = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const CardTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

const CardDesc = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.4;
`;

const InputRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
`;

const InputLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  min-width: 64px;
`;

const StyledInput = styled(Input)`
  flex: 1;
  min-width: 120px;
  max-width: 240px;
`;

const ActionRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
`;

const TracePaneContainer = styled.div`
  margin-top: 8px;
  height: 480px;
  min-height: 0;
  border-radius: 8px;
  border: 1px solid ${Color.BorderColorTwo};
  overflow: hidden;
`;

const EmptyHint = styled.div`
  margin-top: 8px;
  padding: 24px;
  border-radius: 8px;
  border: 1px dashed ${Color.BorderColorTwo};
  background: ${Color.BackgroundSecondary};
  text-align: center;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

// info TraceDebugCard — 输入 topicId/traceId + 查看按钮 + 清空按钮 + TracePane 渲染
// info Q1 修复：父页面仅在 trace 启用时挂载本组件，无需重复传递 isTraceEnabled
export const TraceDebugCard: React.FC = () => {
  // info 当前窗口容器 id（确认框挂载到窗口内，避免被其他窗口遮挡）
  const { containerId } = useWindowWrapperConfigContext();
  const [topicId, setTopicId] = useState('');
  const [traceId, setTraceId] = useState('');
  const [payload, setPayload] = useState<TracePanePayload | null>(null);

  // info 清空本地 trace 数据 hook（manual 触发）
  const [, cleanLocalDataFetch] = useCleanTraceData();

  // info 点击「查看」— 校验输入后设置 payload，触发 TracePane 渲染（TracePage 内部开始轮询）
  const handleView = useCallback(() => {
    if (!topicId.trim() || !traceId.trim()) {
      message.warning('请输入 topicId 和 traceId');
      return;
    }
    setPayload({ topicId: topicId.trim(), traceId: traceId.trim() });
  }, [topicId, traceId]);

  // info 点击「清空本地数据」— 弹确认 Modal，确认后调用 cleanLocalData
  // info Q2 修复：失败时 throw err 让 Modal 保持打开可重试（antd onOk reject 行为）
  const handleClean = useCallback(() => {
    confirm({
      title: '确认清空本地 trace 数据？',
      content: '此操作会清空内存中的 span 数据以及磁盘上的 trace 文件，不可恢复。',
      okText: '清空',
      okType: 'danger',
      cancelText: '取消',
      containerId,
      onOk: async () => {
        try {
          await cleanLocalDataFetch({});
          message.success('本地 trace 数据已清空');
          // info 清空后卸载 TracePane，避免显示陈旧数据
          setPayload(null);
        } catch (err) {
          message.error(`清空失败: ${err instanceof Error ? err.message : String(err)}`);
          // info 抛出错误让 Modal 保持打开，用户可点击重试
          throw err;
        }
      },
    });
  }, [cleanLocalDataFetch, containerId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trace 数据调试</CardTitle>
        <CardDesc>
          输入会话 ID（topicId）和链路 ID（traceId），点击「查看」开始轮询展示 span 树形数据。点击「清空本地数据」会清除内存与磁盘上的全部 trace 数据。
        </CardDesc>
      </CardHeader>

      <InputRow>
        <InputLabel>topicId</InputLabel>
        <StyledInput
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
          placeholder="例如：topic-abc123"
          allowClear
        />
      </InputRow>

      <InputRow>
        <InputLabel>traceId</InputLabel>
        <StyledInput
          value={traceId}
          onChange={(e) => setTraceId(e.target.value)}
          placeholder="例如：trace-xyz789"
          allowClear
        />
      </InputRow>

      <ActionRow>
        {/* info Q1 修复：父页面保证仅在 trace 启用时挂载，按钮始终可用 */}
        <Button
          type="primary"
          icon={<EyeOutlined />}
          onClick={handleView}
        >
          查看
        </Button>
        <Button
          danger
          icon={<DeleteOutlined />}
          onClick={handleClean}
        >
          清空本地数据
        </Button>
      </ActionRow>

      {payload ? (
        <TracePaneContainer>
          <TracePane payload={payload} />
        </TracePaneContainer>
      ) : (
        <EmptyHint>
          输入 topicId 和 traceId 后点击「查看」即可展示 trace 数据
        </EmptyHint>
      )}
    </Card>
  );
};

export default TraceDebugCard;
