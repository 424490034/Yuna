/**
 * 设置工作区：左小节导航 + 右分组卡（基础 / 本地模型 / 接口 / 外观 / 语音与播报）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, message } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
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

// 设置小节
type SectionKey = 'basic' | 'models' | 'api' | 'appearance' | 'voice';

// 小节清单
const SECTIONS: Array<{ key: SectionKey; label: string }> = [
  { key: 'basic', label: '基础' },
  { key: 'models', label: '本地模型' },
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
  const [apiRunning, setApiRunning] = useState(false);
  const [apiPort, setApiPort] = useState<number | null>(null);
  const [apiBusy, setApiBusy] = useState(false);
  const [apiPortDraft, setApiPortDraft] = useState('');
  const [scheme, setScheme] = useState<'light' | 'dark'>('light');
  const [voiceReady, setVoiceReady] = useState('读取中');

  // 读取外观当前配色与接口状态
  useEffect(() => {
    setScheme(document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'light');
    void localLlmApi
      .apiServerStatus()
      .then((s) => {
        setApiRunning(s.running);
        setApiPort(s.port);
        setApiPortDraft(s.port ? String(s.port) : '');
      })
      .catch(() => undefined);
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

  // 切换外观配色（本窗口预览）
  const applyScheme = useCallback((next: 'light' | 'dark') => {
    document.documentElement.setAttribute('data-color-scheme', next);
    setScheme(next);
  }, []);

  // 启停接口服务器
  const toggleApi = useCallback(async () => {
    if (apiBusy) return;
    setApiBusy(true);
    try {
      const next = apiRunning ? await localLlmApi.apiServerStop() : await localLlmApi.apiServerStart();
      setApiRunning(next.running);
      setApiPort(next.port);
    } catch {
      void message.error('接口服务器操作失败');
    } finally {
      setApiBusy(false);
    }
  }, [apiBusy, apiRunning]);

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
        ) : null}

        {section === 'models' ? (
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
        ) : null}

        {section === 'api' ? (
          <>
            <SettingsCard>
              <CardTitle>接口服务</CardTitle>
              <FieldRow>
                <FieldText>
                  <strong>本地 OpenAI 兼容接口</strong>
                  <span>{apiPort ? `http://127.0.0.1:${apiPort}/v1` : '端口由模块分配，启动后显示'}</span>
                </FieldText>
                <Button loading={apiBusy} disabled={apiBusy} onClick={() => void toggleApi()}>
                  {apiRunning ? '停止接口' : '启动接口'}
                </Button>
              </FieldRow>
              {apiPort ? (
                <FieldRow>
                  <FieldText>
                    <strong>接口地址</strong>
                    <Input value={`http://127.0.0.1:${apiPort}/v1`} readOnly />
                  </FieldText>
                  <Button icon={<CopyOutlined />} onClick={() => void copy(`http://127.0.0.1:${apiPort}/v1`)}>
                    复制
                  </Button>
                </FieldRow>
              ) : null}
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
                <span>本地模型窗口预览主题；正式主题跟随 IDE 外观设置</span>
              </FieldText>
              <div>
                <TabPill type="button" $active={scheme === 'light'} onClick={() => applyScheme('light')}>
                  亮色
                </TabPill>{' '}
                <TabPill type="button" $active={scheme === 'dark'} onClick={() => applyScheme('dark')}>
                  深色
                </TabPill>
              </div>
            </FieldRow>
            {apiPortDraft !== '' ? <span>上次记录的接口端口：{apiPortDraft}</span> : null}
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
