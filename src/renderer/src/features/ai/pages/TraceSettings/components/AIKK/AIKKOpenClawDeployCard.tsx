import styled from 'styled-components';
import { Card, Switch, Select } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** Agent 选项类型 */
type AgentOption = {
  /** 选项名称 */
  label: string;
  /** Agent ID */
  value: string;
};

/** OpenClaw 专属配置卡片属性 */
type AIKKOpenClawDeployCardProps = {
  /** 是否启用 OpenClaw 部署 */
  enabled: boolean;
  /** 切换启用状态 */
  onEnabledChange: (enabled: boolean) => void;
  /** 当前选中的 Agent ID */
  selectedAgentId: string;
  /** Agent 选项列表 */
  agentOptions: AgentOption[];
  /** Agent 选择变更回调 */
  onAgentIdChange: (value: string) => void;
};

/** Agent 选择区域容器 */
const AgentSelectWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** Agent 标签 */
const AgentLabel = styled.label`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

/** Agent 描述文本 */
const AgentDesc = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0;
  line-height: 1.5;
`;

/** 技术债提示横幅 */
const TechDebtBanner = styled.div`
  margin-top: 4px;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(250, 173, 20, 0.08);
  border: 1px solid rgba(250, 173, 20, 0.3);
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: #8c6d1f;
`;

/** 关闭状态提示 */
const DisabledHint = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0;
  line-height: 1.5;
`;

/** OpenClaw 专属配置卡片 */
export function AIKKOpenClawDeployCard({
  enabled,
  onEnabledChange,
  selectedAgentId,
  agentOptions,
  onAgentIdChange,
}: AIKKOpenClawDeployCardProps) {
  return (
    <Card
      title="OpenClaw 专属配置"
      extra={
        <Switch
          checked={enabled}
          onChange={onEnabledChange}
          checkedChildren="部署"
          unCheckedChildren="跳过"
        />
      }
      style={{
        borderRadius: 12,
        borderColor: Color.BorderColorTwo,
        background: 'rgba(255, 255, 255, 0.5)',
      }}
      styles={{
        header: {
          padding: '16px 20px',
          borderBottom: enabled
            ? `1px solid ${Color.BorderColorTwo}`
            : 'none',
        },
        body: {
          padding: enabled ? '16px 20px' : '12px 20px 16px',
        },
      }}
    >
      {enabled ? (
        <AgentSelectWrapper>
          <AgentLabel>绑定 Agent</AgentLabel>
          <Select
            value={selectedAgentId || undefined}
            onChange={onAgentIdChange}
            options={agentOptions}
            placeholder="使用默认 Agent"
            allowClear
            style={{ width: '100%' }}
          />
          <AgentDesc>
            选择精灵球与 OpenClaw 通信使用的 Agent，不选择则使用默认 Agent
          </AgentDesc>
          <TechDebtBanner>
            <InfoCircleOutlined
              style={{ marginTop: 2, flexShrink: 0 }}
            />
            <span>
              若取消已部署的 Agent，旧部署文件将暂时保留不会被清理，
              作为技术债后续处理。
            </span>
          </TechDebtBanner>
        </AgentSelectWrapper>
      ) : (
        <DisabledHint>
          OpenClaw 部署已关闭，本次保存不会触发重新部署。
        </DisabledHint>
      )}
    </Card>
  );
}

export default AIKKOpenClawDeployCard;
