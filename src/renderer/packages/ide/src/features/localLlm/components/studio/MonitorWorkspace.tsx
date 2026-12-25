/**
 * 监控页：显卡显存/利用率/温度/功耗、运行实例与最近请求速度柱状图。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Switch } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { LocalLlmMonitorSampleResponse } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { ChipPill, Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { HistoryCurve } from './HistoryCurve';
import {
  BarChart,
  BarColumn,
  CardHint,
  CardTitleRow,
  CurveGrid,
  GpuBlock,
  HeaderActions,
  MeterFill,
  MeterTrack,
  MonitorHeader,
  MonitorWrap,
  PanelCard,
  StatGrid,
  StatValue,
} from './monitorStyled';

// 监控面板
export function MonitorWorkspace(): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  // 最近一次采样
  const [sample, setSample] = useState<LocalLlmMonitorSampleResponse | null>(null);
  // 自动刷新开关
  const [autoRefresh, setAutoRefresh] = useState(true);
  // 单次请求进行中
  const [busy, setBusy] = useState(false);
  // 拉取失败标记
  const [failed, setFailed] = useState(false);

  // 采样在途锁（避免单次采样超过 2 秒时间隔重叠并发打后端）
  const sampleLockRef = useRef(false);
  // 拉取一次采样
  const refresh = useCallback(async () => {
    if (sampleLockRef.current) return;
    sampleLockRef.current = true;
    setBusy(true);
    try {
      const next = await localLlmApi.monitorSample();
      setSample(next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      sampleLockRef.current = false;
      setBusy(false);
    }
  }, []);

  // 2 秒轮询；组件卸载即停止
  useEffect(() => {
    void refresh();
    if (!autoRefresh) {
      return;
    }
    const timer = setInterval(() => {
      void refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [autoRefresh, refresh]);

  // 最近请求速度序列（时间正序）
  const speedSeries = (sample?.recentRequests ?? [])
    .slice(0, 20)
    .reverse()
    .map((r) => r.tokensPerSecond ?? 0);
  const maxSpeed = Math.max(1, ...speedSeries);
  const validSpeeds = (sample?.recentRequests ?? [])
    .map((r) => r.tokensPerSecond)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const avgSpeed = validSpeeds.length > 0
    ? (validSpeeds.reduce((a, b) => a + b, 0) / validSpeeds.length).toFixed(1)
    : '—';
  // 运行实例摘要文案
  const instanceSummary =
    (sample?.instances ?? [])
      .map((i) => t('llm.{{p0}}（{{p1}}）', { p0: i.modelId, p1: i.state }))
      .join(t('llm.、')) || t('llm.当前没有运行中的实例');

  return (
    <MonitorWrap>
      <MonitorHeader>
        <div>
          <Eyebrow>{t('llm.本机运行状态 · 每 2 秒刷新')}</Eyebrow>
          <ViewTitle>{t('llm.监控')}</ViewTitle>
        </div>
        <HeaderActions>
          <span>{t('llm.自动刷新')}</span>
          <Switch checked={autoRefresh} onChange={setAutoRefresh} />
          <Button icon={<ReloadOutlined />} loading={busy} disabled={busy} onClick={() => void refresh()}>
            {t('llm.立即刷新')}
          </Button>
        </HeaderActions>
      </MonitorHeader>

      {failed ? <CardHint>{t('llm.监控数据拉取失败，稍后自动重试')}</CardHint> : null}

      <StatGrid>
        <PanelCard>
          <strong>{t('llm.运行实例')}</strong>
          <StatValue>{sample?.instances.length ?? 0}</StatValue>
          <CardHint>
            {instanceSummary}
          </CardHint>
        </PanelCard>
        <PanelCard>
          <strong>{t('llm.最近请求平均速度')}</strong>
          <StatValue>{avgSpeed} tok/s</StatValue>
          <CardHint>{t('llm.基于最近 {{p0}} 次接口请求统计', { p0: validSpeeds.length })}</CardHint>
        </PanelCard>
        <PanelCard>
          <strong>{t('llm.平均首包延迟（TTFT）')}</strong>
          <StatValue>{sample && sample.ttftStats.samples > 0 ? `${sample.ttftStats.avgMs} ms` : '—'}</StatValue>
          <CardHint>
            {t('llm.基于最近 {{p0}} 次请求的首包响应统计', { p0: sample?.ttftStats.samples ?? 0 })}
          </CardHint>
        </PanelCard>
        <PanelCard>
          <strong>{t('llm.上下文预算')}</strong>
          <StatValue>
            {sample?.contextBudgetTokens ? `${Math.round(sample.contextBudgetTokens / 1024)}K` : '—'}
          </StatValue>
          <CardHint>
            {sample?.contextBudgetTokens
              ? t('llm.{{p0}} tokens（当前加载预设）', { p0: sample.contextBudgetTokens })
              : t('llm.加载模型后显示当前上下文窗口大小')}
          </CardHint>
        </PanelCard>
      </StatGrid>

      <CurveGrid>
        <HistoryCurve
          title={t('llm.显存占用历史')}
          unit="GB"
          maxScale={12}
          values={(sample?.gpuHistory ?? []).map((p) => (p.usedMiB ?? 0) / 1024)}
          formatValue={(v) => v.toFixed(2)}
        />
        <HistoryCurve
          title={t('llm.GPU 利用率历史')}
          unit="%"
          maxScale={100}
          values={(sample?.gpuHistory ?? []).map((p) => p.utilPercent ?? 0)}
          formatValue={(v) => v.toFixed(0)}
        />
        <HistoryCurve
          title={t('llm.核心温度历史')}
          unit="°C"
          maxScale={100}
          values={(sample?.gpuHistory ?? []).map((p) => p.tempC ?? 0)}
          formatValue={(v) => v.toFixed(0)}
        />
        <HistoryCurve
          title={t('llm.显卡功耗历史')}
          unit="W"
          maxScale={250}
          values={(sample?.gpuHistory ?? []).map((p) => p.powerW ?? 0)}
          formatValue={(v) => v.toFixed(1)}
        />
      </CurveGrid>

      <PanelCard>
        <CardTitleRow>
          <strong>{t('llm.显卡实时监控')}</strong>
          {sample?.gpu.available ? (
            <ChipPill $tone="success">{t('llm.nvidia-smi 在线')}</ChipPill>
          ) : (
            <ChipPill>{t('llm.未检测到 nvidia-smi（非 N 卡或未装驱动时不可用）')}</ChipPill>
          )}
        </CardTitleRow>
        {sample?.gpu.available ? (
          sample.gpu.gpus.map((gpu) => {
            const usedGb = gpu.usedMiB !== null ? (gpu.usedMiB / 1024).toFixed(2) : '—';
            const totalGb = gpu.totalMiB !== null ? (gpu.totalMiB / 1024).toFixed(2) : '—';
            const pct =
              gpu.usedMiB !== null && gpu.totalMiB ? Math.min(100, (gpu.usedMiB / gpu.totalMiB) * 100) : 0;
            return (
              <GpuBlock key={gpu.index}>
                <CardTitleRow>
                  <strong>
                    GPU {gpu.index} · {gpu.name}
                  </strong>
                  <span>
                    {usedGb} / {totalGb} GB
                  </span>
                </CardTitleRow>
                <MeterTrack>
                  <MeterFill $percent={pct} />
                </MeterTrack>
                <CardHint>
                  {t('llm.显存占用 {{p0}}% · 核心利用率 {{p1}}% · 温度 {{p2}} °C · 功耗 {{p3}} W', {
                    p0: Math.round(pct),
                    p1: gpu.utilPercent ?? '—',
                    p2: gpu.tempC ?? '—',
                    p3: gpu.powerW ?? '—',
                  })}
                </CardHint>
              </GpuBlock>
            );
          })
        ) : (
          <CardHint>
            {t('llm.未读取到显卡实时指标（可能无 NVIDIA 显卡或未安装驱动工具）。上方仍展示实例与接口请求统计。')}
          </CardHint>
        )}
      </PanelCard>

      <PanelCard>
        <CardTitleRow>
          <strong>{t('llm.最近 20 次请求输出速度')}</strong>
          <span>{t('llm.单位：token/s')}</span>
        </CardTitleRow>
        <BarChart aria-label={t('llm.最近请求输出速度柱状图')}>
          {speedSeries.map((value, index) => (
            <BarColumn
              key={`${index}-${value}`}
              title={`${value} token/s`}
              $heightPercent={value > 0 ? Math.max(4, (value / maxSpeed) * 100) : 2}
            />
          ))}
          {speedSeries.length === 0 ? (
            <CardHint>{t('llm.暂无接口请求记录；通过 API 服务器调用模型后会在这里显示速度')}</CardHint>
          ) : null}
        </BarChart>
      </PanelCard>
    </MonitorWrap>
  );
}
