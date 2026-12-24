/**
 * 开发者页的 API 服务器参数卡。
 */
import type { ReactElement } from 'react';
import { Input, InputNumber, Select, Switch } from 'antd';
import type { ApiServerSettings } from '../../../../../../../../shared/localLlm/apiServer';
import { Card, Field, Hint } from './developerWorkspaceStyled';

// 参数卡属性
interface DeveloperSettingsCardProps {
  settings: ApiServerSettings;
  onPatch: (patch: Partial<ApiServerSettings>) => void;
  // 当前接口实际运行端口与运行状态（用于区分输入框配置端口与正在监听的端口）
  listeningPort?: number | null;
  running?: boolean;
}

// 服务器参数卡
export function DeveloperSettingsCard(props: DeveloperSettingsCardProps): ReactElement {
  const { settings, listeningPort, running } = props;
  return (
    <Card>
      <Field>
        <span>端口</span>
        <InputNumber
          min={1024}
          max={65535}
          value={settings.port}
          onChange={(value) =>
            props.onPatch({ port: typeof value === 'number' ? value : settings.port })
          }
        />
        <Hint>
          {running && listeningPort
            ? listeningPort === settings.port
              ? `当前正在监听端口：${listeningPort}`
              : `当前实际监听端口：${listeningPort}（输入框的新端口需保存并重启接口后生效）`
            : `当前未运行 · 点击启动后监听配置端口：${settings.port}`}
        </Hint>
      </Field>
      <Field>
        <span>监听地址</span>
        <Select
          value={settings.bind}
          options={[
            { value: 'localhost', label: '仅 127.0.0.1' },
            { value: 'lan', label: '所有网卡（局域网可访问）' },
          ]}
          onChange={(value: 'localhost' | 'lan') => props.onPatch({ bind: value })}
        />
      </Field>
      <Field>
        <span>API Key（留空 = 不鉴权；客户端用 Authorization: Bearer &lt;key&gt;）</span>
        <Input
          value={settings.apiKey}
          onChange={(event) => props.onPatch({ apiKey: event.target.value })}
        />
      </Field>
      <Field>
        <span>默认模型 ID（请求未指定模型时；空 = 已加载的模型）</span>
        <Input
          value={settings.defaultModelId}
          onChange={(event) => props.onPatch({ defaultModelId: event.target.value })}
        />
      </Field>
      <Field>
        <span>允许跨域（CORS）</span>
        <Switch checked={settings.cors} onChange={(checked) => props.onPatch({ cors: checked })} />
      </Field>
      <Field>
        <span>未知模型时回退到默认 / 已加载模型</span>
        <Switch
          checked={settings.unknownModelFallback}
          onChange={(checked) => props.onPatch({ unknownModelFallback: checked })}
        />
      </Field>
      <Field>
        <span>应用打开管理页时自动启动服务器</span>
        <Switch
          checked={settings.autoStart}
          onChange={(checked) => props.onPatch({ autoStart: checked })}
        />
      </Field>
      <Field>
        <span>请求指定模型未加载时自动加载（关闭则返回 409；重启接口服务器后生效）</span>
        <Switch
          checked={settings.autoLoadOnRequest !== false}
          onChange={(checked) => props.onPatch({ autoLoadOnRequest: checked })}
        />
      </Field>
      <Field>
        <span>空闲多少分钟自动卸载模型（0 = 不自动卸载；重启接口服务器后生效）</span>
        <InputNumber
          min={0}
          max={240}
          value={settings.idleUnloadMinutes ?? 0}
          onChange={(value) =>
            props.onPatch({ idleUnloadMinutes: typeof value === 'number' ? Math.max(0, value) : 0 })
          }
        />
      </Field>
    </Card>
  );
}
