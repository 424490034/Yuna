/**
 * 工作台：左侧石板主面板、统一 API 条与概览卡片，右侧操作步骤引导列。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, message } from 'antd';
import {
  ApiOutlined,
  CheckOutlined,
  CopyOutlined,
  DatabaseOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { LocalLlmSnapshot } from '../../../../../../../../shared/localLlm/contracts';
import type { LocalLlmController } from '../../hooks/useLocalLlmController';
import { localLlmApi } from '../../apis/localLlmApi';
import { defaultT, type TFunction } from '../../../../../../agent-chat/src/i18n';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../../../../../shared/localLlm/apiServer';
import { resolveUnifiedApiPort } from '../../utils/apiEndpoint';
import { formatBytes } from '../../utils/modelFormat';
import { ChipPill } from '../../theme/plinthShell.styles';
import {
  buildAttentionItems,
  buildHardwareRows,
  buildRecentRows,
  describePreset,
} from './studioHelpers';
import { QuickstartCard } from './QuickstartCard';
import {
  ApiBar,
  ApiMono,
  BottomGrid,
  CardHint,
  HeroButtons,
  HeroSlab,
  HeroTitle,
  KvGrid,
  NextColumn,
  NextEyebrow,
  PebbleCard,
  RecentRow,
  SlabBar,
  SlabBarFill,
  SlabPanel,
  SlabTag,
  StepHead,
  StepNum,
  StepTitle,
  StudioGrid,
  StudioLeft,
} from './studioStyled';

// 工作台可跳转的目标
export type StudioTarget = 'library' | 'find' | 'coding' | 'developer' | 'settings';

// 工作台属性
interface StudioWorkspaceProps {
  // 页面控制器
  controller: LocalLlmController;
  // 当前快照
  snapshot: LocalLlmSnapshot;
  // 跳转其它页面
  onNavigate: (target: StudioTarget) => void;
}

// 复制文本到剪贴板
async function copyText(text: string, t: TFunction = defaultT): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    void message.success(t('llm.已复制'));
  } catch {
    void message.warning(t('llm.剪贴板不可用，请手动复制'));
  }
}

// 工作台页面
export function StudioWorkspace({ controller, snapshot, onNavigate }: StudioWorkspaceProps): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  // 接口服务器运行状态
  const [apiState, setApiState] = useState<{ running: boolean; port: number | null }>({
    running: false,
    port: null,
  });
  // 已保存的配置端口（接口未启动时用于展示目标地址）
  const [configuredApiPort, setConfiguredApiPort] = useState<number>(DEFAULT_API_SERVER_SETTINGS.port);
  // 接口开关请求中
  const [apiBusy, setApiBusy] = useState(false);
  // 推荐加载进行中
  const [launchBusy, setLaunchBusy] = useState(false);

  // 读取接口服务器状态
  useEffect(() => {
    let active = true;
    void Promise.all([localLlmApi.apiServerStatus(), localLlmApi.apiServerSettingsGet()])
      .then(([status, cfg]) => {
        if (active) {
          setApiState({ running: status.running, port: status.port });
          setConfiguredApiPort(cfg.port);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [snapshot.revision]);

  // 推荐首个可加载模型作为默认推荐项
  const recommended =
    snapshot.models.find((m) => m.loadable && !m.instanceState) ??
    snapshot.models.find((m) => m.loadable) ??
    null;
  // 当前运行实例
  const running = snapshot.instances.find((i) => i.state !== 'unloaded') ?? null;
  // 当前运行或推荐模型
  const focusModel =
    (running ? snapshot.models.find((m) => m.id === running.modelId) : null) ?? recommended;
  // 硬件概况
  const hw = buildHardwareRows(snapshot, t);
  // 最近使用与注意事项
  const recent = buildRecentRows(snapshot, t);
  const attention = buildAttentionItems(snapshot, t);
  // 接口地址
  const baseUrl = resolveUnifiedApiPort(apiState, configuredApiPort).baseUrl;
  // 显存占比（估算 / 最大显存）
  const vramRatio =
    focusModel && hw && hw.maxGpuBytes > 0
      ? Math.min(100, Math.round(((focusModel.estimatedMemoryBytes ?? 0) / hw.maxGpuBytes) * 100))
      : 0;

  // 启动推荐模型
  const handleLaunch = useCallback(async () => {
    if (!recommended || launchBusy) {
      return;
    }
    setLaunchBusy(true);
    try {
      await controller.loadInstance(recommended.id, {
        contextSize: 4096,
        gpuLayers: 999,
      });
    } finally {
      setLaunchBusy(false);
    }
  }, [controller, launchBusy, recommended]);

  // 开关接口服务器
  const toggleApi = useCallback(async () => {
    if (apiBusy) {
      return;
    }
    setApiBusy(true);
    try {
      const next = apiState.running
        ? await localLlmApi.apiServerStop()
        : await localLlmApi.apiServerStart();
      setApiState({ running: next.running, port: next.port });
    } catch {
      void message.error(t('llm.接口服务器操作失败'));
      void localLlmApi.apiServerStatus()
        .then((s) => setApiState({ running: s.running, port: s.port }))
        .catch(() => undefined);
    } finally {
      setApiBusy(false);
    }
  }, [apiBusy, apiState.running, t]);

  return (
    <StudioGrid>
      <StudioLeft>
        <HeroSlab>
          <SlabTag>
            {t('llm.{{p0}} · 本机推理引擎', { p0: focusModel?.quantization ?? 'GGUF' })}
          </SlabTag>
          <HeroTitle>
            {running
              ? t('llm.{{p0}} 正在本机运行', { p0: focusModel?.displayName ?? '' })
              : t('llm.本地模型，选个模型就能跑')}
          </HeroTitle>
          <SlabPanel>
            <div>{t('llm.参数：上下文 4096 · GPU 分层自动 · KV 缓存默认')}</div>
            <div>
              {t('llm.显存估算：{{p0}}', {
                p0: focusModel ? formatBytes(focusModel.estimatedMemoryBytes) : '—',
              })}
              {hw ? ` ${t('llm./ {{p0}} 显存', { p0: hw.vramText })}` : ''} · {describePreset(focusModel, t)}
            </div>
            <SlabBar>
              <SlabBarFill $percent={vramRatio} />
            </SlabBar>
          </SlabPanel>
          <HeroButtons>
            {running ? (
              <Button
                danger
                icon={<PoweroffOutlined />}
                loading={controller.pending.has('unloadInstance')}
                onClick={() => void controller.unloadInstance(running.id, false)}
              >
                {t('llm.停止模型')}
              </Button>
            ) : (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                loading={launchBusy}
                disabled={!recommended || launchBusy}
                onClick={() => void handleLaunch()}
              >
                {recommended
                  ? t('llm.启动 {{p0}}', { p0: recommended.quantization ?? '' })
                  : t('llm.暂无模型可启动')}
              </Button>
            )}
            <Button icon={<MessageOutlined />} onClick={() => onNavigate('coding')}>
              {t('llm.去对话')}
            </Button>
            <Button icon={<DatabaseOutlined />} onClick={() => onNavigate('library')}>
              {t('llm.模型库')}
            </Button>
          </HeroButtons>
          {focusModel ? (
            <span>{focusModel.id}</span>
          ) : (
            <CardHint>{t('llm.还没有模型，点右侧「找模型」下载一个')}</CardHint>
          )}
        </HeroSlab>

        <ApiBar>
          <strong>{t('llm.统一 API 地址')}</strong>
          <ChipPill $tone={apiState.running ? 'success' : 'neutral'}>
            {apiState.running ? t('llm.接口运行中') : t('llm.接口未启动')}
          </ChipPill>
          <ApiMono title={baseUrl}>{baseUrl}</ApiMono>
          <Button icon={<CopyOutlined />} onClick={() => void copyText(baseUrl, t)}>
            {t('llm.复制地址')}
          </Button>
          <Button
            icon={apiState.running ? <PoweroffOutlined /> : <PlayCircleOutlined />}
            loading={apiBusy}
            disabled={apiBusy}
            onClick={() => void toggleApi()}
          >
            {apiState.running ? t('llm.停止接口') : t('llm.启动接口')}
          </Button>
          <Button type="link" onClick={() => onNavigate('developer')}>
            {t('llm.客户端怎么接 →')}
          </Button>
        </ApiBar>

        <BottomGrid>
          <PebbleCard>
            <StepTitle>{t('llm.硬件概况')}</StepTitle>
            {hw ? (
              <KvGrid>
                <dt>CPU</dt>
                <dd title={hw.cpuText}>{hw.cpuText}</dd>
                <dt>{t('llm.显卡')}</dt>
                <dd title={hw.gpuText}>{hw.gpuText}</dd>
                <dt>{t('llm.显存')}</dt>
                <dd>{hw.vramText}</dd>
                <dt>{t('llm.内存')}</dt>
                <dd>{hw.ramText}</dd>
              </KvGrid>
            ) : (
              <CardHint>{t('llm.硬件信息读取中…')}</CardHint>
            )}
            {hw ? <CardHint>{hw.tierHint}</CardHint> : null}
          </PebbleCard>

          <PebbleCard>
            <StepTitle>{t('llm.最近使用')}</StepTitle>
            {recent.length > 0 ? (
              recent.map((item) => (
                <RecentRow key={item.id}>
                  <span title={item.title}>{item.title}</span>
                  <ChipPill>{item.meta}</ChipPill>
                </RecentRow>
              ))
            ) : (
              <CardHint>{t('llm.还没有模型记录')}</CardHint>
            )}
          </PebbleCard>

          <PebbleCard>
            <StepTitle>{t('llm.需要注意')}</StepTitle>
            {attention.map((line) => (
              <CardHint key={line}>• {line}</CardHint>
            ))}
            <Button
              type="link"
              size="small"
              icon={<ReloadOutlined />}
              loading={controller.pending.has('scanModels')}
              onClick={() => void controller.scanModels()}
            >
              {t('llm.重新扫描模型目录')}
            </Button>
          </PebbleCard>
        </BottomGrid>
      </StudioLeft>

      <NextColumn>
        <QuickstartCard controller={controller} onGoChat={() => onNavigate('coding')} />
        <div>
          <NextEyebrow>{t('llm.下一步')}</NextEyebrow>
          <PebbleCard>
            <StepHead>
              <StepNum>1</StepNum>
              <StepTitle>{t('llm.模型')}</StepTitle>
            </StepHead>
            <CardHint>
              {focusModel
                ? t('llm.当前选用 {{p0}}，也可以在模型库换别的。', { p0: focusModel.displayName })
                : t('llm.还没有可用模型，去「找模型」下载适合本机显存的小模型。')}
            </CardHint>
            <div>
              <Button size="small" shape="round" icon={<ThunderboltOutlined />} onClick={() => onNavigate('find')}>
                {t('llm.找模型')}
              </Button>
            </div>
          </PebbleCard>
        </div>

        <PebbleCard>
          <StepHead>
            <StepNum>2</StepNum>
            <StepTitle>{t('llm.运行参数')}</StepTitle>
          </StepHead>
          <CardHint>{t('llm.上下文 4096 · GPU 分层按显存估算；加载后在右侧详情里可细调。')}</CardHint>
          <div>
            <Button size="small" shape="round" icon={<CheckOutlined />} onClick={() => onNavigate('library')}>
              {t('llm.模型详情与参数')}
            </Button>
          </div>
        </PebbleCard>

        <PebbleCard>
          <StepHead>
            <StepNum>3</StepNum>
            <StepTitle>{t('llm.API 地址 → 客户端接入')}</StepTitle>
          </StepHead>
          <ApiMono>{baseUrl}</ApiMono>
          <div>
            <Button size="small" shape="round" icon={<ApiOutlined />} onClick={() => onNavigate('developer')}>
              {t('llm.客户端怎么接')}
            </Button>
          </div>
        </PebbleCard>
      </NextColumn>
    </StudioGrid>
  );
}
