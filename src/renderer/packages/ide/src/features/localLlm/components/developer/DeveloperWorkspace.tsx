import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, SideStack, NoticeBar } from '../plinth/plinthPage.styles';
import { ChipPill } from '../../theme/plinthShell.styles';
/**
 * 开发者页：本地 API 服务器（OpenAI 兼容）设置、启停状态与请求日志。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type {
  ApiRequestLog,
  ApiServerSettings,
  ApiServerStatus,
} from '../../../../../../../../shared/localLlm/apiServer';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../../../../../shared/localLlm/apiServer';
import type {
  PhonePairing,
  PhoneStatus,
} from '../../../../../../../../shared/localLlm/phone';
import { localLlmApi } from '../../apis/localLlmApi';
import { Row, Hint, Card } from './developerWorkspaceStyled';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { DeveloperLogCard } from './DeveloperLogCard';
import { DeveloperPhoneCard } from './DeveloperPhoneCard';
import { DeveloperSettingsCard } from './DeveloperSettingsCard';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 开发者工作区
export function DeveloperWorkspace(): ReactElement {
  // 当前语言翻译函数
  const t = useLocalLlmT();
  // 设置
  const [settings, setSettings] = useState<ApiServerSettings>(DEFAULT_API_SERVER_SETTINGS);
  // 状态
  const [status, setStatus] = useState<ApiServerStatus>({ running: false, port: null, address: null });
  // 日志
  const [logs, setLogs] = useState<ApiRequestLog[]>([]);
  // 手机访问状态
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  // 配对信息
  const [pairing, setPairing] = useState<PhonePairing | null>(null);
  // 手机卡操作在途状态（防配对链接/换码并发乱序）
  const [phoneBusy, setPhoneBusy] = useState(false);
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 辅助操作进行中（刷新 / 记录 / 断开）
  const [opsBusy, setOpsBusy] = useState(false);
  // 刷新互斥引用（不触发引用变化避免 effect 死循环）
  const opsLockRef = useRef(false);
  // 写作训练记录概况
  const [records, setRecords] = useState<{
    count: number;
    bytes: number;
    lastAt: number | null;
    file: string;
    journal?: { lines: number; file: string };
  } | null>(null);
  // 导出结果
  const [exported, setExported] = useState<string | null>(null);

  // 导出训练记录
  const exportRecords = useCallback(async () => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      const result = await localLlmApi.writingRecordsExport();
      setExported(t('llm.{{p0}}（{{p1}} 条）', { p0: result.file, p1: result.count }));
    } catch {
      setMessage(t('llm.导出失败'));
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy, t]);

  // 清空训练记录
  const clearRecords = useCallback(async () => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      await localLlmApi.writingRecordsClear();
      setRecords(await localLlmApi.writingRecordsInfo());
      setExported(null);
      setMessage(t('llm.已清空训练记录'));
    } catch {
      setMessage(t('llm.清空失败'));
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy, t]);

  // 读取状态与日志
  const refresh = useCallback(async () => {
    if (opsLockRef.current) return;
    opsLockRef.current = true;
    setOpsBusy(true);
    try {
      setStatus(await localLlmApi.apiServerStatus());
      setLogs(await localLlmApi.apiServerLogs());
      setPhone(await localLlmApi.phoneStatus());
      setRecords(await localLlmApi.writingRecordsInfo());
    } catch {
      setMessage(t('llm.无法读取服务器状态'));
    } finally {
      opsLockRef.current = false;
      setOpsBusy(false);
    }
  }, [t]);

  // 切换手机访问
  const setPhoneEnabled = useCallback(async (enabled: boolean) => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    try {
      setPhone(await localLlmApi.phoneSetEnabled(enabled));
      setPairing(null);
    } catch {
      setMessage(t('llm.无法切换手机访问'));
    } finally {
      setPhoneBusy(false);
    }
  }, [phoneBusy, t]);

  // 读取配对链接
  const loadPairing = useCallback(async () => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    try {
      setPairing(await localLlmApi.phonePairing());
    } catch {
      setMessage(t('llm.手机访问未就绪，无法生成配对链接'));
    } finally {
      setPhoneBusy(false);
    }
  }, [phoneBusy, t]);

  // 轮换配对码
  const rotateToken = useCallback(async () => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    try {
      setPairing(await localLlmApi.phoneNewToken());
      setPhone(await localLlmApi.phoneStatus());
    } catch {
      setMessage(t('llm.无法生成新的配对码'));
    } finally {
      setPhoneBusy(false);
    }
  }, [phoneBusy, t]);

  // 断开一个手机
  const disconnectPhone = useCallback(async (clientId: string) => {
    if (opsBusy) return;
    setOpsBusy(true);
    try {
      await localLlmApi.phoneDisconnect(clientId);
      setPhone(await localLlmApi.phoneStatus());
    } catch {
      setMessage(t('llm.断开失败'));
    } finally {
      setOpsBusy(false);
    }
  }, [opsBusy, t]);

  // 打开时读取
  useEffect(() => {
    void localLlmApi
      .apiServerSettingsGet()
      .then(setSettings)
      .catch(() => undefined);
    void refresh();
  }, [refresh]);

  // 保存设置
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.apiServerSettingsSave(settings));
      setMessage(t('llm.设置已保存'));
    } catch {
      setMessage(t('llm.保存失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, settings, t]);

  // 启动
  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await localLlmApi.apiServerSettingsSave(settings);
      setSettings(saved);
      setStatus(await localLlmApi.apiServerStart());
      setMessage(t('llm.服务器已启动'));
    } catch {
      setMessage(t('llm.启动失败（端口可能被占用）'));
    } finally {
      setBusy(false);
    }
  }, [busy, settings, t]);

  // 停止
  const stop = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setStatus(await localLlmApi.apiServerStop());
      setMessage(t('llm.服务器已停止'));
    } catch {
      setMessage(t('llm.停止失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.本机接口 · OpenAI 与 Anthropic 兼容')}</Eyebrow>
          <ViewTitle>{t('llm.开发者')}</ViewTitle>
          <MetaLine>{t('llm.为第三方客户端提供 OpenAI 与 Anthropic 兼容接口，支持自动加载、API Key 鉴权与局域网访问。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={status.running ? 'success' : 'neutral'}>{status.running ? t('llm.接口运行中') : t('llm.接口未运行')}</ChipPill>
          <Button loading={opsBusy} disabled={opsBusy} onClick={() => void refresh()}>{t('llm.刷新日志')}</Button>
        </HeadActions>
      </PageHeader>
      <Card>
        <Row>
          <strong>{t('llm.本地 API 服务器')}</strong>
          <Hint>{status.running ? t('llm.运行中 · {{p0}}', { p0: status.address ?? '' }) : t('llm.未运行')}</Hint>
          {status.running ? (
            <Button size="small" danger loading={busy} disabled={busy} onClick={() => void stop()}>{t('llm.停止')}</Button>
          ) : (
            <Button size="small" type="primary" loading={busy} disabled={busy} onClick={() => void start()}>{t('llm.启动')}</Button>
          )}
          <Button size="small" loading={busy} disabled={busy} onClick={() => void save()}>{t('llm.保存设置')}</Button>
        </Row>
        <NoticeBar>{t('llm.OpenAI 兼容：GET /v1/models、POST /v1/chat/completions 与 /v1/completions；Anthropic 兼容：POST /v1/messages 与 /v1/messages/count_tokens（均支持流式）。')}</NoticeBar>
        {message ? <Hint>{message}</Hint> : null}
      </Card>
      <CardGrid>
        <SideStack>
          <DeveloperSettingsCard
            settings={settings}
            running={status.running}
            listeningPort={status.port}
            onPatch={(patch) => setSettings((previous) => ({ ...previous, ...patch }))}
          />
          <Card>
            <strong>{t('llm.写作训练记录')}</strong>
            <Hint>
              {records
                ? `${t('llm.{{p0}} 条 · {{p1}} KB', { p0: records.count, p1: Math.round(records.bytes / 1024) })}${records.lastAt ? t('llm. · 最近 {{p0}}', { p0: new Date(records.lastAt).toLocaleString() }) : ''}${records.journal ? t('llm. · 流水 {{p0}} 行', { p0: records.journal.lines }) : ''}`
                : t('llm.未读取')}
            </Hint>
            <Row>
              <Button size="small" loading={opsBusy} disabled={opsBusy} onClick={() => void exportRecords()}>{t('llm.导出 JSONL')}</Button>
              <Button size="small" loading={opsBusy} disabled={opsBusy} onClick={() => void clearRecords()}>{t('llm.清空')}</Button>
            </Row>
            {exported ? <Hint>{t('llm.已导出：{{p0}}', { p0: exported })}</Hint> : null}
            <Hint>{t('llm.每次成功的写作请求（提示词与输出）都会记在这里，可用于整理训练数据。')}</Hint>
          </Card>
        </SideStack>
        <SideStack>
          <DeveloperPhoneCard
            phone={phone}
            pairingUrl={pairing?.url ?? null}
            busy={opsBusy || phoneBusy}
            onToggle={(checked) => void setPhoneEnabled(checked)}
            onLoadPairing={() => void loadPairing()}
            onRotate={() => void rotateToken()}
            onDisconnect={(id) => void disconnectPhone(id)}
          />
          <DeveloperLogCard logs={logs} />
        </SideStack>
      </CardGrid>
    </PageCanvas>
  );
}
