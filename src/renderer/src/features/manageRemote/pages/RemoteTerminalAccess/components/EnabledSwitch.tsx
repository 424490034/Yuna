import { Switch } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

/** 开关容器 */
const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border-radius: 8px;
  background: ${Color.EdgeWhiteAlpha08};
`;

/** 开关文案区 */
const SwitchText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 标题 */
const Title = styled.div`
  font-size: 14px;
  font-weight: 500;
  color: ${Color.TextPrimary};
`;

/** 说明文案 */
const Description = styled.div`
  font-size: 12px;
  color: ${Color.TextSecondary};
`;

/** 外部终端连接开关 */
export const EnabledSwitch = (props: {
  enabled: boolean;
  loading: boolean;
  onChange: (enabled: boolean) => void;
}) => {
  return (
    <SwitchRow>
      <SwitchText>
        <Title>允许外部终端连接</Title>
        <Description>开启后，外部浏览器可通过 TOTP + WS token 访问本机命令行</Description>
      </SwitchText>
      <Switch checked={props.enabled} loading={props.loading} onChange={props.onChange} />
    </SwitchRow>
  );
};
