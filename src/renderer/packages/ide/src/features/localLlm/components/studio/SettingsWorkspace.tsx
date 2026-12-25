/**
 * 设置工作区：左小节导航 + 右分组卡（基础 / 本地模型 / 接口 / 外观）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, message, Select } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../../../../../shared/localLlm/apiServer';
import { normalizeLocale, useI18n } from '../../../../../../agent-chat/src/i18n';
import { localLlmApi } from '../../apis/localLlmApi';
import { resolveUnifiedApiPort } from '../../utils/apiEndpoint';
import { ChipPill, TabPill } from '../../theme/plinthShell.styles';
import {
  CardTitle,
  FieldRow,
  FieldText,
  LanguageSelectControl,
  SettingsBody,
  SettingsCard,
  SettingsGrid,
  SubNav,
  SubNavItem,
} from './settingsStyled';
import { NetworkStorageSettings } from './NetworkStorageSettings';
import { GlossaryCard } from './GlossaryCard';
import { ModelImportSettings } from './ModelImportSettings';
import { EngineDiagnosticsCard } from '../EngineDiagnosticsCard';

// 设置小节
type SectionKey = 'basic' | 'models' | 'network' | 'api' | 'appearance';

// 小节清单（labelKey 为翻译键，渲染时按当前语言取文案）
const SECTIONS: Array<{ key: SectionKey; labelKey: string }> = [
  { key: 'basic', labelKey: 'llm.基础' },
  { key: 'models', labelKey: 'llm.本地模型' },
  { key: 'network', labelKey: 'llm.网络与存储' },
  { key: 'api', labelKey: 'llm.接口' },
  { key: 'appearance', labelKey: 'llm.外观' },
];

// 属性
interface SettingsWorkspaceProps {
  // 当前快照
  snapshot: LocalLlmSnapshot;
  // 刷新快照
  onRefresh: () => void;
  // 重扫模型
  onScan: () => void;
  // 扫描进行中
  scanning: boolean;
  // 前往开发者页
  onGoDeveloper: () => void;
}

// 设置工作区
export function SettingsWorkspace(props: SettingsWorkspaceProps): ReactElement {
  const { snapshot, onRefresh, onScan, scanning, onGoDeveloper } = props;
  const { t, locale, setLocale } = useI18n();
  const [section, setSection] = useState<SectionKey>('basic');
  const [apiStatus, setApiStatus] = useState<{ running: boolean; port: number | null }>({ running: false, port: null });
  const [apiBusy, setApiBusy] = useState(false);
  const [configuredApiPort, setConfiguredApiPort] = useState(DEFAULT_API_SERVER_SETTINGS.port);
  const [scheme, setScheme] = useState<'light' | 'dark'>('light');
  const [accentColor, setAccentColor] = useState('');
  const [languageSaving, setLanguageSaving] = useState(false);
  // 同步防重标记，避免语言保存未结束时重复提交
  const languageSavingRef = useRef(false);

  // 读取接口状态，并监听根属性以实时展示当前 IDE 配色（只读，本地不覆盖主题）
  useEffect(() => {
    const readScheme = (): void => {
      const next = document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light';
      setScheme(next);
      setAccentColor(getComputedStyle(document.documentElement).getPropertyValue('--void-accent').trim());
    };
    readScheme();
    const observer = new MutationObserver(readScheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'style'] });
    void Promise.all([localLlmApi.apiServerStatus(), localLlmApi.apiServerSettingsGet()])
      .then(([s, cfg]) => {
        setApiStatus({ running: s.running, port: s.port });
        setConfiguredApiPort(cfg.port);
      })
      .catch(() => undefined);
    return () => observer.disconnect();
  }, []);

  // 启停接口服务器
  const toggleApi = useCallback(async () => {
    if (apiBusy) return;
    setApiBusy(true);
    try {
      const next = apiStatus.running ? await localLlmApi.apiServerStop() : await localLlmApi.apiServerStart();
      setApiStatus({ running: next.running, port: next.port });
    } catch {
      void message.error(t('llm.接口服务器操作失败'));
    } finally {
      // 结束后统一以后端真实状态为准回读一次，避免失败时残留假状态
      const fresh = await localLlmApi.apiServerStatus().catch(() => null);
      const cfg = await localLlmApi.apiServerSettingsGet().catch(() => null);
      if (fresh) setApiStatus({ running: fresh.running, port: fresh.port });
      if (cfg) setConfiguredApiPort(cfg.port);
      setApiBusy(false);
    }
  }, [apiBusy, apiStatus.running, t]);

  const apiPortView = resolveUnifiedApiPort(apiStatus, configuredApiPort);

  // 复制文本
  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      void message.success(t('llm.已复制'));
    } catch {
      void message.warning(t('llm.剪贴板不可用'));
    }
  }, [t]);

  // 切换界面语言：立即生效并保存到宿主设置，保存失败时回滚
  const handleLanguageChange = useCallback(
    async (next: string) => {
      const nextLocale = normalizeLocale(next);
      if (nextLocale === locale || languageSavingRef.current) {
        return;
      }
      const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
      if (!shell) {
        void message.error(t('llm.界面语言保存失败'));
        return;
      }
      languageSavingRef.current = true;
      setLanguageSaving(true);
      const previousLocale = locale;
      setLocale(nextLocale);
      try {
        const result = (await shell.invoke('settings:set', { language: nextLocale })) as { ok?: unknown } | null;
        if (!result || result.ok !== true) {
          throw new Error('settings-language-save-failed');
        }
      } catch {
        setLocale(previousLocale);
        void message.error(t('llm.界面语言保存失败'));
      } finally {
        languageSavingRef.current = false;
        setLanguageSaving(false);
      }
    },
    [locale, setLocale, t],
  );

  const hw = snapshot.capabilities?.hardware;

  return (
    <SettingsGrid>
      <SubNav aria-label={t('llm.设置小节')}>
        {SECTIONS.map((item) => (
          <SubNavItem
            key={item.key}
            type="button"
            $active={section === item.key}
            onClick={() => setSection(item.key)}
          >
            <span>{t(item.labelKey)}</span>
          </SubNavItem>
        ))}
      </SubNav>

      <SettingsBody>
        {section === 'basic' ? (
          <>
          <SettingsCard>
            <CardTitle>{t('llm.基础')}</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.引擎模块状态')}</strong>
                <span>{t('llm.管理器状态与模块版本（{{p0}}）', { p0: snapshot.module?.moduleId ?? t('llm.未配置') })}</span>
              </FieldText>
              <ChipPill $tone={snapshot.managerState === 'ready' ? 'success' : 'warning'}>
                {snapshot.managerState}
              </ChipPill>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.模块版本')}</strong>
                <span>{snapshot.module?.moduleVersion ?? '—'}</span>
              </FieldText>
              <Button icon={<ReloadOutlined />} onClick={onRefresh}>
                {t('llm.刷新状态')}
              </Button>
            </FieldRow>
            {hw ? (
              <FieldRow>
                <FieldText>
                  <strong>{t('llm.本机平台')}</strong>
                  <span>
                    {t('llm.{{p0}} / {{p1}} · CPU {{p2}} 线程', {
                      p0: hw.platform,
                      p1: hw.arch,
                      p2: hw.logicalCores,
                    })}
                  </span>
                </FieldText>
              </FieldRow>
            ) : null}
          </SettingsCard>
          <SettingsCard>
            <CardTitle>{t('llm.引擎故障诊断')}</CardTitle>
            <FieldText>
              <span>{t('llm.识别 Windows 安全策略拦截（如 os error 4551）、显存不足、端口冲突与缺运行库等常见问题并给出步骤。')}</span>
            </FieldText>
            <EngineDiagnosticsCard />
          </SettingsCard>
          <GlossaryCard />
          </>
        ) : null}

        {section === 'network' ? <NetworkStorageSettings /> : null}

        {section === 'models' ? (
          <>
          <SettingsCard>
            <CardTitle>{t('llm.本地模型')}</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.模型目录扫描')}</strong>
                <span>
                  {t('llm.已发现 {{p0}} 个模型，其中 {{p1}} 个可直接加载', {
                    p0: snapshot.models.length,
                    p1: snapshot.models.filter((m) => m.loadable).length,
                  })}
                </span>
              </FieldText>
              <Button loading={scanning} disabled={scanning} onClick={onScan}>
                {t('llm.立即扫描')}
              </Button>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.默认启动参数')}</strong>
                <span>{t('llm.上下文 4096 · GPU 分层拉满（按显存估算校验）；单模型可在模型库详情中自定义')}</span>
              </FieldText>
            </FieldRow>
          </SettingsCard>
          <ModelImportSettings />
          </>
        ) : null}

        {section === 'api' ? (
          <>
            <SettingsCard>
              <CardTitle>{t('llm.接口服务')}</CardTitle>
              <FieldRow>
                <FieldText>
                  <strong>{t('llm.本地 OpenAI 兼容接口')}</strong>
                  <span>
                    {apiStatus.running
                      ? t('llm.运行中 · 端口 {{p0}}', { p0: apiPortView.displayPort })
                      : t('llm.未运行 · 配置端口 {{p0}}', { p0: apiPortView.displayPort })}
                  </span>
                </FieldText>
                <Button loading={apiBusy} disabled={apiBusy} onClick={() => void toggleApi()}>
                  {apiStatus.running ? t('llm.停止接口') : t('llm.启动接口')}
                </Button>
              </FieldRow>
              <FieldRow>
                <FieldText>
                  <strong>{t('llm.统一 API 地址')}</strong>
                  <Input value={apiPortView.baseUrl} readOnly />
                </FieldText>
                <Button icon={<CopyOutlined />} onClick={() => void copy(apiPortView.baseUrl)}>
                  {t('llm.复制')}
                </Button>
              </FieldRow>
            </SettingsCard>
            <SettingsCard>
              <CardTitle>{t('llm.接入更多客户端')}</CardTitle>
              <FieldText>
                <span>{t('llm.开发者页提供 Anthropic Messages 兼容、接口日志与按模式设置。')}</span>
              </FieldText>
              <div>
                <TabPill type="button" $active={false} onClick={onGoDeveloper}>
                  {t('llm.打开开发者设置')}
                </TabPill>
              </div>
            </SettingsCard>
          </>
        ) : null}

        {section === 'appearance' ? (
          <SettingsCard>
            <CardTitle>{t('llm.外观')}</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.配色模式')}</strong>
                <span>{t('llm.本地模型窗口颜色与当前 IDE 所选主题保持一致，修改 IDE 主题后自动同步')}</span>
              </FieldText>
              <ChipPill $tone="accent">
                {scheme === 'dark' ? t('llm.深色（跟随 IDE）') : t('llm.亮色（跟随 IDE）')}
              </ChipPill>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>{t('llm.主题强调色')}</strong>
                <span>{accentColor || t('llm.随主题变量解析')}</span>
              </FieldText>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>{t('settings.language')}</strong>
                <span>{t('settings.languageHint')}</span>
              </FieldText>
              <LanguageSelectControl>
                <Select
                  aria-label={t('settings.language')}
                  value={locale}
                  loading={languageSaving}
                  disabled={languageSaving}
                  onChange={(value: string) => {
                    void handleLanguageChange(value);
                  }}
                  options={[
                    { value: 'zh-CN', label: t('settings.languageZh') },
                    { value: 'en', label: t('settings.languageEn') },
                  ]}
                />
              </LanguageSelectControl>
            </FieldRow>
          </SettingsCard>
        ) : null}

      </SettingsBody>
    </SettingsGrid>
  );
}
