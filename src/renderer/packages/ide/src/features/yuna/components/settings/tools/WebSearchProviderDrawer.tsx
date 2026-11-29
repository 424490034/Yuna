// info 网页搜索源富配置抽屉（联网机制说明、默认源、分组源卡片、免费链与整份保存）
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Button, Form, InputNumber, Select } from 'antd';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import type { FormInstance } from 'antd';
import { useI18n } from '../../../i18n';
import type {
  WebSearchStoreConfig,
  WebSearchTestProviderInput,
  WebSearchTestProviderResult,
} from '../../../apis/builtinTools';
import {
  groupWebSearchProviderEntries,
  listWebSearchProviderEntries,
} from './webSearchProviderCatalog';
import { buildWebSearchDrawerValues } from './builtinToolsWebSearch';
import { WebSearchFreeChainCard } from './WebSearchFreeChainCard';
import { WebSearchProviderCard, type WebSearchTestState } from './WebSearchProviderCard';

// info 抽屉入参
export interface WebSearchProviderDrawerProps {
  // info 是否可见
  open: boolean;
  // info 抽屉标题
  title: string;
  // info 当前搜索配置
  config: WebSearchStoreConfig | undefined;
  // info 保存中
  saving: boolean;
  // info 挂载容器（当前窗口浮层根）
  containerEl: HTMLElement | null;
  // info 提交表单值
  onSubmit: (values: Record<string, unknown>) => void;
  // info 关闭抽屉
  onClose: () => void;
  // info 请求连接测试
  testProvider: (input: WebSearchTestProviderInput) => Promise<WebSearchTestProviderResult>;
}

/**
 * 网页搜索源富配置抽屉
 */
export function WebSearchProviderDrawer(props: WebSearchProviderDrawerProps) {
  const { open, title, config, saving, containerEl, onSubmit, onClose, testProvider } = props;
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 表单实例
  const [form] = Form.useForm<Record<string, unknown>>();
  // info 各源连接测试展示态
  const [testStates, setTestStates] = useState<Record<string, WebSearchTestState>>({});
  // info 仍在挂载的标记（避免关闭后异步回写）
  const mountedRef = useRef(true);

  // info 合并预设与库内配置后的搜索源条目
  const entries = useMemo(
    () => listWebSearchProviderEntries(config?.providers ?? []),
    [config],
  );
  // info 按中/国际/自建分组
  const groups = useMemo(() => groupWebSearchProviderEntries(entries), [entries]);
  // info 初始值（含默认搜索源，空串表示自动）
  const initialValues = useMemo(
    () =>
      buildWebSearchDrawerValues(
        config?.providers ?? [],
        config?.defaultSearchProvider,
        config?.timeoutSeconds,
      ),
    [config],
  );
  // info 默认搜索源选项（自动 + 全部搜索源）
  const defaultOptions = useMemo(
    () => [
      { value: '', label: t('settings.builtinTools.ws.defaultAuto') },
      ...entries.map((entry) => ({ value: entry.row.id, label: entry.preset.name })),
    ],
    [entries, t],
  );

  // info 抽屉打开时重置表单与测试结果
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setTestStates({});
  }, [form, open]);

  // info 组件卸载标记
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // info 各卡片测试回调
  const handleTest = useCallback(
    async (formInstance: FormInstance<Record<string, unknown>>, providerId: string) => {
      const rawKey = formInstance.getFieldValue(`provider.${providerId}.apiKey`);
      const rawBase = formInstance.getFieldValue(`provider.${providerId}.baseUrl`);
      const apiKey = typeof rawKey === 'string' ? rawKey.trim() : '';
      const baseUrl = typeof rawBase === 'string' ? rawBase.trim() : '';
      setTestStates((prev) => ({ ...prev, [providerId]: { loading: true } }));
      try {
        const result = await testProvider({
          providerId,
          ...(apiKey ? { apiKey } : {}),
          ...(baseUrl ? { baseUrl } : {}),
        });
        if (!mountedRef.current) return;
        setTestStates((prev) => ({ ...prev, [providerId]: { loading: false, result } }));
      } catch {
        if (!mountedRef.current) return;
        setTestStates((prev) => ({
          ...prev,
          [providerId]: {
            loading: false,
            result: { ok: false, latencyMs: 0, error: t('settings.builtinTools.ws.testFailed') },
          },
        }));
      }
    },
    [t, testProvider],
  );

  // info 提交表单
  const handleFinish = useCallback(
    (values: Record<string, unknown>) => {
      onSubmit(values);
    },
    [onSubmit],
  );

  // info 抽屉内文档/样例外链统一交给系统浏览器打开，避免内嵌窗口导航
  const handleExternalLinkClick = useCallback((event: MouseEvent<HTMLFormElement>) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (!href || !/^https?:\/\//i.test(href)) return;
    event.preventDefault();
    const shell = window.yunaShell;
    if (shell) {
      void shell.invoke('shell:openExternalUrl', href).catch(() => {});
      return;
    }
    window.open(href, '_blank', 'noopener,noreferrer');
  }, []);

  return (
    <SettingsOverlayDrawer
      open={open}
      title={title}
      width={560}
      onClose={onClose}
      // info 复用内置抽屉主题类，仅以 --void-* 令牌着色
      rootClassName="ref-ws-drawer"
      // info 挂载当前窗口设置浮层根，避免祖先 transform 限制 fixed 层级
      getContainer={containerEl ?? false}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={handleFinish}
        onClick={handleExternalLinkClick}
      >
        {/* info 顶部说明区：联网搜索调度机制 + 默认搜索源 */}
        <section className="ref-ws-intro">
          <p className="ref-ws-intro-desc">{t('settings.builtinTools.ws.intro')}</p>
          <Form.Item
            className="ref-ws-default-field"
            name="defaultSearchProvider"
            label={t('settings.builtinTools.ws.defaultProvider')}
          >
            <Select
              options={defaultOptions}
              // info 触发器与下拉面板挂载令牌类，避免落到 antd 默认深色外观
              classNames={{ root: 'ref-ws-select', popup: { root: 'ref-ws-select-popup' } }}
            />
          </Form.Item>
          <Form.Item
            className="ref-ws-default-field"
            name="timeoutSeconds"
            label={t('settings.builtinTools.ws.timeoutSeconds')}
          >
            <InputNumber min={1} max={300} precision={0} className="ref-ws-timeout-input" />
          </Form.Item>
        </section>
        {/* info 按分组渲染源卡片 */}
        {groups.map((group) => (
          <section key={group.key} className="ref-ws-group">
            <h3 className="ref-ws-group-title">{t(group.labelKey)}</h3>
            <div className="ref-ws-provider-list">
              {group.items.map((entry) => (
                <WebSearchProviderCard
                  key={entry.row.id}
                  preset={entry.preset}
                  row={entry.row}
                  t={t}
                  form={form}
                  testState={testStates[entry.row.id]}
                  onTest={(providerId) => void handleTest(form, providerId)}
                />
              ))}
            </div>
          </section>
        ))}
        {/* info 免费源说明卡（不可编辑） */}
        <WebSearchFreeChainCard t={t} />
        {/* info 保存按钮：请求期间强制 loading */}
        <div className="ref-builtin-tool-actions ref-ws-actions">
          <Button type="primary" htmlType="submit" loading={saving}>
            {saving ? t('settings.builtinTools.saving') : t('common.save')}
          </Button>
        </div>
      </Form>
    </SettingsOverlayDrawer>
  );
}
