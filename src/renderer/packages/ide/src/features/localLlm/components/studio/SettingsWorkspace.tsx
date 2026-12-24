/**
 * 设置工作区：左小节导航 + 右分组卡（基础 / 本地模型 / 接口 / 外观 / 语音与播报）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, message } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../../../../../shared/localLlm/apiServer';
import { resolveUnifiedApiPort } from '../../utils/apiEndpoint';
import { ChipPill, TabPill } from '../../theme/plinthShell.styles';
import {
  CardTitle,
  FieldRow,
  FieldText,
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
type SectionKey = 'basic' | 'models' | 'network' | 'api' | 'appearance' | 'voice';

// 小节清单
const SECTIONS: Array<{ key: SectionKey; label: string }> = [
  { key: 'basic', label: '基础' },
  { key: 'models', label: '本地模型' },
  { key: 'network', label: '网络与存储' },
  { key: 'api', label: '接口' },
  { key: 'appearance', label: '外观' },
  { key: 'voice', label: '语音与播报' },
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
  // 前往语音页
  onGoVoice: () => void;
}

// 设置工作区
export function SettingsWorkspace(props: SettingsWorkspaceProps): ReactElement {
  const { snapshot, onRefresh, onScan, scanning, onGoDeveloper, onGoVoice } = props;
  const [section, setSection] = useState<SectionKey>('basic');
  const [apiStatus, setApiStatus] = useState<{ running: boolean; port: number | null }>({ running: false, port: null });
  const [apiBusy, setApiBusy] = useState(false);
  const [configuredApiPort, setConfiguredApiPort] = useState(DEFAULT_API_SERVER_SETTINGS.port);
  const [scheme, setScheme] = useState<'light' | 'dark'>('light');
  const [accentColor, setAccentColor] = useState('');
  const [voiceReady, setVoiceReady] = useState('读取中');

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

  // 读取语音资源就绪摘要
  useEffect(() => {
    void localLlmApi
      .voiceStatus()
      .then((s) => {
        setVoiceReady(`语音识别服务：${s.whisperServer ? '已就绪' : '未下载'} · 朗读工具：${s.ttsTool ? '已就绪' : '未下载'}`);
      })
      .catch(() => setVoiceReady('语音状态读取失败'));
  }, []);

  // 启停接口服务器
  const toggleApi = useCallback(async () => {
    if (apiBusy) return;
    setApiBusy(true);
    try {
      const next = apiStatus.running ? await localLlmApi.apiServerStop() : await localLlmApi.apiServerStart();
      setApiStatus({ running: next.running, port: next.port });
    } catch {
      void message.error('接口服务器操作失败');
    } finally {
      // 结束后统一以后端真实状态为准回读一次，避免失败时残留假状态
      const fresh = await localLlmApi.apiServerStatus().catch(() => null);
      const cfg = await localLlmApi.apiServerSettingsGet().catch(() => null);
      if (fresh) setApiStatus({ running: fresh.running, port: fresh.port });
      if (cfg) setConfiguredApiPort(cfg.port);
      setApiBusy(false);
    }
  }, [apiBusy, apiStatus.running]);

  const apiPortView = resolveUnifiedApiPort(apiStatus, configuredApiPort);

  // 复制文本
  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      void message.success('已复制');
    } catch {
      void message.warning('剪贴板不可用');
    }
  }, []);

  const hw = snapshot.capabilities?.hardware;

  return (
    <SettingsGrid>
      <SubNav aria-label="设置小节">
        {SECTIONS.map((item) => (
          <SubNavItem
            key={item.key}
            type="button"
            $active={section === item.key}
            onClick={() => setSection(item.key)}
          >
            <span>{item.label}</span>
          </SubNavItem>
        ))}
      </SubNav>

      <SettingsBody>
        {section === 'basic' ? (
          <>
          <SettingsCard>
            <CardTitle>基础</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>引擎模块状态</strong>
                <span>管理器状态与模块版本（{snapshot.module?.moduleId ?? '未配置'}）</span>
              </FieldText>
              <ChipPill $tone={snapshot.managerState === 'ready' ? 'success' : 'warning'}>
                {snapshot.managerState}
              </ChipPill>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>模块版本</strong>
                <span>{snapshot.module?.moduleVersion ?? '—'}</span>
              </FieldText>
              <Button icon={<ReloadOutlined />} onClick={onRefresh}>
                刷新状态
              </Button>
            </FieldRow>
            {hw ? (
              <FieldRow>
                <FieldText>
                  <strong>本机平台</strong>
                  <span>
                    {hw.platform} / {hw.arch} · CPU {hw.logicalCores} 线程
                  </span>
                </FieldText>
              </FieldRow>
            ) : null}
          </SettingsCard>
          <SettingsCard>
            <CardTitle>引擎故障诊断</CardTitle>
            <FieldText>
              <span>识别 Windows 安全策略拦截（如 os error 4551）、显存不足、端口冲突与缺运行库等常见问题并给出步骤。</span>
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
            <CardTitle>本地模型</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>模型目录扫描</strong>
                <span>已发现 {snapshot.models.length} 个模型，其中 {snapshot.models.filter((m) => m.loadable).length} 个可直接加载</span>
              </FieldText>
              <Button loading={scanning} disabled={scanning} onClick={onScan}>
                立即扫描
              </Button>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>默认启动参数</strong>
                <span>上下文 4096 · GPU 分层拉满（按显存估算校验）；单模型可在模型库详情中自定义</span>
              </FieldText>
            </FieldRow>
          </SettingsCard>
          <ModelImportSettings />
          </>
        ) : null}

        {section === 'api' ? (
          <>
            <SettingsCard>
              <CardTitle>接口服务</CardTitle>
              <FieldRow>
                <FieldText>
                  <strong>本地 OpenAI 兼容接口</strong>
                  <span>{apiStatus.running ? `运行中 · 端口 ${apiPortView.displayPort}` : `未运行 · 配置端口 ${apiPortView.displayPort}`}</span>
                </FieldText>
                <Button loading={apiBusy} disabled={apiBusy} onClick={() => void toggleApi()}>
                  {apiStatus.running ? '停止接口' : '启动接口'}
                </Button>
              </FieldRow>
              <FieldRow>
                <FieldText>
                  <strong>统一 API 地址</strong>
                  <Input value={apiPortView.baseUrl} readOnly />
                </FieldText>
                <Button icon={<CopyOutlined />} onClick={() => void copy(apiPortView.baseUrl)}>
                  复制
                </Button>
              </FieldRow>
            </SettingsCard>
            <SettingsCard>
              <CardTitle>接入更多客户端</CardTitle>
              <FieldText>
                <span>开发者页提供 Anthropic Messages 兼容、接口日志与按模式设置。</span>
              </FieldText>
              <div>
                <TabPill type="button" $active={false} onClick={onGoDeveloper}>
                  打开开发者设置
                </TabPill>
              </div>
            </SettingsCard>
          </>
        ) : null}

        {section === 'appearance' ? (
          <SettingsCard>
            <CardTitle>外观</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>配色模式</strong>
                <span>本地模型窗口颜色与当前 IDE 所选主题保持一致，修改 IDE 主题后自动同步</span>
              </FieldText>
              <ChipPill $tone="accent">{scheme === 'dark' ? '深色（跟随 IDE）' : '亮色（跟随 IDE）'}</ChipPill>
            </FieldRow>
            <FieldRow>
              <FieldText>
                <strong>主题强调色</strong>
                <span>{accentColor || '随主题变量解析'}</span>
              </FieldText>
            </FieldRow>
          </SettingsCard>
        ) : null}

        {section === 'voice' ? (
          <SettingsCard>
            <CardTitle>语音与播报</CardTitle>
            <FieldRow>
              <FieldText>
                <strong>语音资源状态</strong>
                <span>{voiceReady}</span>
              </FieldText>
              <Button onClick={onGoVoice}>管理语音资源</Button>
            </FieldRow>
          </SettingsCard>
        ) : null}
      </SettingsBody>
    </SettingsGrid>
  );
}
