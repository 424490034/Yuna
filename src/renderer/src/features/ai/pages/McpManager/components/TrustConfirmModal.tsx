// info MCP Server 信任确认弹窗
// info 用于 stdio Server 首次启动前的安全门控确认
import React from 'react';
import { Button } from 'antd';
import { WarningFilled } from '@ant-design/icons';
import styled from 'styled-components';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 内容容器
const Content = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
`;

// info 警告条
const WarnBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(250, 173, 20, 0.12);
  color: ${Color.Warning};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
`;

// info 信息行
const InfoLine = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
`;

// info 标签文本
const Label = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

// info 值文本
const Value = styled.span`
  color: ${Color.TextColor};
  font-family: 'Monaco', 'Menlo', monospace;
  word-break: break-all;
`;

// info 参数容器
const ArgsWrapper = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// info 参数项
const ArgTag = styled.span`
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: ${FontSize.XSmall};
  padding: 2px 6px;
  border-radius: 4px;
  background: ${Color.BackgroundSecondary};
  color: ${Color.TextColor};
`;

// info 组件 Props
interface TrustConfirmModalProps {
  // info 弹窗是否打开
  open: boolean;
  // info Server 名称
  serverName: string;
  // info stdio 命令
  command: string;
  // info stdio 参数列表
  args: string[];
  // info 是否加载中（信任确认进行中）
  loading?: boolean;
  // info 确认回调
  onConfirm: () => void;
  // info 取消回调
  onCancel: () => void;
}

export const TrustConfirmModal: React.FC<TrustConfirmModalProps> = ({
  open,
  serverName,
  command,
  args,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  // info 渲染参数列表
  const renderArgs = React.useCallback(() => {
    if (!args || args.length === 0) {
      return <Value>(无参数)</Value>;
    }
    return (
      <ArgsWrapper>
        {args.map((arg, idx) => (
          // info 参数可能重复，使用 index 作为 key 一部分保证唯一
          <ArgTag key={`${idx}-${arg}`}>{arg}</ArgTag>
        ))}
      </ArgsWrapper>
    );
  }, [args]);

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      open={open}
      title="确认信任此 Server"
      onCancel={onCancel}
      footer={
        <>
          <Button onClick={onCancel} disabled={loading}>
            取消
          </Button>
          <Button type="primary" onClick={onConfirm} loading={loading}>
            确认信任
          </Button>
        </>
      }
    >
      <Content>
        <WarnBanner>
          <WarningFilled />
          <span>此 Server 将在你的计算机上执行命令，请确认来源可信</span>
        </WarnBanner>
        <InfoLine>
          <Label>Server 名称</Label>
          <Value>{serverName}</Value>
        </InfoLine>
        <InfoLine>
          <Label>命令</Label>
          <Value>{command}</Value>
        </InfoLine>
        <InfoLine>
          <Label>参数</Label>
          {renderArgs()}
        </InfoLine>
      </Content>
    </Modal>
  );
};
