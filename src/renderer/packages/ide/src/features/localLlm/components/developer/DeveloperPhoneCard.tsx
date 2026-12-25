/**
 * 开发者页的手机访问卡：状态、开关、配对与已连接设备。
 */
import type { ReactElement } from 'react';
import { Button, Input, Switch } from 'antd';
import type { PhoneStatus } from '../../../../../../../../shared/localLlm/phone';
import { Card, Hint, Row } from './developerWorkspaceStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 手机卡属性
interface DeveloperPhoneCardProps {
  phone: PhoneStatus | null;
  pairingUrl: string | null;
  busy: boolean;
  onToggle: (enabled: boolean) => void;
  onLoadPairing: () => void;
  onRotate: () => void;
  onDisconnect: (clientId: string) => void;
}

// 手机访问卡
export function DeveloperPhoneCard(props: DeveloperPhoneCardProps): ReactElement {
  const { phone } = props;
  // 当前语言翻译函数
  const t = useLocalLlmT();
  return (
    <Card>
      <Row>
        <strong>{t('llm.手机访问')}</strong>
        <Hint>
          {phone
            ? `${
                phone.state === 'on'
                  ? `${t('llm.监听中 · 端口 {{p0}}', { p0: phone.port })}${phone.addresses.length ? ` · ${phone.addresses.join(', ')}` : ''}`
                  : phone.state === 'error'
                    ? t('llm.错误：{{p0}}', { p0: phone.error ?? t('llm.未知') })
                    : t('llm.未开启')
              }${t('llm. · 已连接 {{p0}} 台', { p0: phone.clients.length })}`
            : t('llm.未读取')}
        </Hint>
        <Switch checked={phone?.enabled ?? false} disabled={props.busy} onChange={props.onToggle} />
        <Button size="small" loading={props.busy} disabled={!phone?.enabled || props.busy} onClick={props.onLoadPairing}>
          {t('llm.配对链接')}
        </Button>
        <Button size="small" loading={props.busy} disabled={!phone?.enabled || props.busy} onClick={props.onRotate}>
          {t('llm.换新配对码')}
        </Button>
      </Row>
      {props.pairingUrl ? (
        <Input.TextArea readOnly rows={2} value={props.pairingUrl} aria-label={t('llm.手机配对链接')} />
      ) : null}
      {(phone?.clients ?? []).map((client) => (
        <Row key={client.id}>
          <Hint>
            {client.device} · {client.address} · {new Date(client.connectedAt).toLocaleTimeString()}
          </Hint>
          <Button size="small" loading={props.busy} disabled={props.busy} onClick={() => props.onDisconnect(client.id)}>
            {t('llm.断开')}
          </Button>
        </Row>
      ))}
    </Card>
  );
}
