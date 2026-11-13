// info 单个网页搜索源配置卡（状态徽标、获取 Key、Key/Base URL、启用开关与连接测试）
import { useMemo } from 'react';
import { Button, Form, Input, Switch } from 'antd';
import type { FormInstance } from 'antd';
import type { WebSearchProviderPreset } from '../../../../../../../../../shared/websearch/providerPresets';
import type {
  WebSearchProviderConfig,
  WebSearchTestProviderResult,
} from '../../../apis/builtinTools';

// info 连接测试展示态
export interface WebSearchTestState {
  // info 是否请求中
  loading: boolean;
  // info 最近一次结果
  result?: WebSearchTestProviderResult;
}

// info 卡片入参
export interface WebSearchProviderCardProps {
  // info 预设元数据
  preset: WebSearchProviderPreset;
  // info 行配置
  row: WebSearchProviderConfig;
  // info i18n 翻译函数
  t: (key: string) => string;
  // info 表单实例
  form: FormInstance<Record<string, unknown>>;
  // info 连接测试展示态
  testState?: WebSearchTestState;
  // info 触发连接测试
  onTest: (providerId: string) => void;
}

// info 状态徽标（免费 / 已配置 / 未配置；可选 Key 源无 Key 时按免费展示）
function resolveStatus(
  preset: WebSearchProviderPreset,
  apiKey: string,
  t: (key: string) => string,
): { label: string; className: string } {
  if (!preset.requiresKey) {
    if (preset.keyOptional && apiKey.trim().length > 0) {
      return { label: t('settings.builtinTools.statusConfigured'), className: 'ref-mcp-status--connected' };
    }
    return { label: t('settings.builtinTools.ws.freeBadge'), className: 'ref-mcp-status--connected' };
  }
  if (apiKey.trim().length > 0) {
    return { label: t('settings.builtinTools.statusConfigured'), className: 'ref-mcp-status--connected' };
  }
  return { label: t('settings.builtinTools.statusNotConfigured'), className: 'ref-mcp-status--not-started' };
}

/**
 * 网页搜索源配置卡片
 */
export function WebSearchProviderCard(props: WebSearchProviderCardProps) {
  const { preset, row, t, form, testState, onTest } = props;
  // info 实时监听 Key 输入，驱动状态徽标
  const watchedKey = Form.useWatch(`provider.${row.id}.apiKey`, form);
  const apiKey = typeof watchedKey === 'string' ? watchedKey : row.apiKey;
  // info 状态徽标
  const status = useMemo(() => resolveStatus(preset, apiKey, t), [apiKey, preset, t]);
  // info 测试结果
  const result = testState?.result;

  return (
    <section className="ref-ws-provider-card">
      <div className="ref-ws-provider-head">
        <span className="ref-ws-provider-name">{preset.name}</span>
        <span className={`ref-mcp-status ${status.className}`}>{status.label}</span>
      </div>
      <p className="ref-ws-provider-desc">{preset.description}</p>
      <div className="ref-ws-provider-meta">
        {/* info 获取 Key 官方入口 */}
        <a className="ref-ws-provider-link" href={preset.docsUrl} target="_blank" rel="noreferrer">
          {t('settings.builtinTools.ws.getKey')}
        </a>
      </div>
      {/* info 必配或可选 Key 的源展示输入框，纯免费源隐藏 */}
      {(preset.requiresKey || preset.keyOptional) && (
        <Form.Item
          className="ref-ws-provider-field"
          name={`provider.${row.id}.apiKey`}
          label={t('settings.builtinTools.ws.apiKey')}
        >
          <Input.Password
            autoComplete="off"
            aria-label={preset.name}
            placeholder={preset.keyPlaceholder}
          />
        </Form.Item>
      )}
      {/* info 仅允许自定义 Base URL 的源展示输入框 */}
      {preset.supportsBaseUrl && (
        <Form.Item
          className="ref-ws-provider-field"
          name={`provider.${row.id}.baseUrl`}
          label={t('settings.builtinTools.ws.baseUrl')}
        >
          <Input autoComplete="off" aria-label={`${preset.name} Base URL`} placeholder={preset.defaultBaseUrl} />
        </Form.Item>
      )}
      <div className="ref-ws-provider-foot">
        <div className="ref-ws-provider-switch">
          <span className="ref-settings-git-label">{t('settings.builtinTools.ws.enable')}</span>
          <Form.Item name={`provider.${row.id}.enabled`} valuePropName="checked" noStyle>
            <Switch size="small" aria-label={`${preset.name} enabled`} />
          </Form.Item>
        </div>
        <Button
          size="small"
          loading={testState?.loading}
          aria-label={`test ${preset.name}`}
          onClick={() => onTest(row.id)}
        >
          {testState?.loading ? t('settings.builtinTools.ws.testing') : t('settings.builtinTools.ws.test')}
        </Button>
      </div>
      {/* info 测试结果：成功展示耗时与样例，失败展示脱敏错误 */}
      {result?.ok && (
        <div className="ref-ws-test-result ref-ws-test-result--ok">
          <span className="ref-ws-test-latency">{`✓ ${result.latencyMs}ms`}</span>
          {result.sample && (
            <a className="ref-ws-test-sample" href={result.sample.url} target="_blank" rel="noreferrer">
              {result.sample.title || result.sample.url}
            </a>
          )}
        </div>
      )}
      {result && !result.ok && (
        <p className="ref-ws-test-result ref-ws-test-result--error" role="alert">
          {result.error || t('settings.builtinTools.ws.testFailed')}
        </p>
      )}
    </section>
  );
}
