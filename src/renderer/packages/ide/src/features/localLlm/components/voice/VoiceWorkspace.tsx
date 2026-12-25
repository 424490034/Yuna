import { PageCanvas, PageHeader, HeadTitleBox, MetaLine, HeadActions, CardGrid, SideStack, NoticeBar, StatGrid } from '../plinth/plinthPage.styles';
import { ChipPill } from '../../theme/plinthShell.styles';
/**
 * 语音页：语音输入 / 朗读设置、资源状态与下载、朗读测试。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input } from 'antd';
import {
  DEFAULT_VOICE_SETTINGS,
  encodeWav,
  WHISPER_MODELS,
  type VoiceSettings,
  type VoiceStatus,
} from '../../../../../../../../shared/localLlm/voice';
import { localLlmApi } from '../../apis/localLlmApi';
import { Card, Row, Hint } from './voiceWorkspaceStyled';
import { Eyebrow, ViewTitle } from '../../theme/plinthShell.styles';
import { VoiceDownloadCard } from './VoiceDownloadCard';
import { VoiceSettingsCard } from './VoiceSettingsCard';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 把浏览器录制的音频转成 16 kHz 单声道 WAV 的 base64
async function blobToWavBase64(blob: Blob): Promise<string> {
  const decoded = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
  const rate = 16000;
  const ratio = decoded.sampleRate / rate;
  const length = Math.floor(decoded.length / ratio);
  const channel = decoded.getChannelData(0);
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) samples[i] = channel[Math.floor(i * ratio)] ?? 0;
  const wav = encodeWav(samples, rate);
  let binary = '';
  for (let i = 0; i < wav.length; i += 1) binary += String.fromCharCode(wav[i]);
  return btoa(binary);
}

// 语音页
export function VoiceWorkspace(): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 设置
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  // 状态
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  // 朗读测试文本
  const [speakText, setSpeakText] = useState('');
  // 忙碌
  const [busy, setBusy] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 下载的语音模型
  const [whisperFile, setWhisperFile] = useState<string>(WHISPER_MODELS[0].file);
  // 播放中的音频
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // 录音中
  const [recording, setRecording] = useState(false);
  // 开始录音请求中（麦克风授权等待）
  const [starting, setStarting] = useState(false);
  // 停止朗读请求中
  const [stoppingSpeak, setStoppingSpeak] = useState(false);
  // 识别请求中
  const [transcribing, setTranscribing] = useState(false);
  // 录音器
  const recorderRef = useRef<MediaRecorder | null>(null);
  // 录音数据块
  const chunksRef = useRef<Blob[]>([]);
  // 语音识别结果
  const [transcript, setTranscript] = useState('');

  // 刷新按钮独立 busy 状态（不与下载保存 busy 混用）
  const [refreshBusy, setRefreshBusy] = useState(false);
  // 读取状态
  const refresh = useCallback(async () => {
    setRefreshBusy(true);
    try {
      setStatus(await localLlmApi.voiceStatus());
    } catch {
      setMessage(t('llm.无法读取语音状态'));
    } finally {
      setRefreshBusy(false);
    }
  }, [t]);

  // 打开时读取
  useEffect(() => {
    void localLlmApi
      .voiceSettingsGet()
      .then(setSettings)
      .catch(() => undefined);
    void refresh();
  }, [refresh]);

  // 保存设置
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      setSettings(await localLlmApi.voiceSettingsSave(settings));
      setMessage(t('llm.语音设置已保存'));
      await refresh();
    } catch {
      setMessage(t('llm.保存失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, refresh, settings, t]);

  // 下载资源
  const download = useCallback(
    async (what: Parameters<typeof localLlmApi.voiceGet>[0], label: string) => {
      if (busy) return;
      setBusy(true);
      setMessage(t('llm.正在下载 {{p0}}…', { p0: label }));
      try {
        const result = await localLlmApi.voiceGet(what);
        setMessage(result.ok ? t('llm.{{p0}} 下载完成', { p0: label }) : result.error);
        await refresh();
      } catch {
        setMessage(t('llm.{{p0}} 下载失败', { p0: label }));
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, t],
  );

  // 取消正在进行的语音资源下载
  const cancelDownload = useCallback(async () => {
    try {
      await localLlmApi.voiceCancelGet();
      setMessage(t('llm.已请求取消下载'));
    } catch {
      setMessage(t('llm.取消下载失败'));
    }
  }, [t]);

  // 朗读测试
  const speak = useCallback(async () => {
    if (busy || !speakText.trim()) return;
    setBusy(true);
    setMessage(t('llm.正在生成语音…'));
    try {
      const result = await localLlmApi.voiceSpeak(`test-${Date.now()}`, speakText);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setMessage(t('llm.已生成 {{p0}} 段语音', { p0: result.parts.length }));
      // 顺序播放各段
      const play = (index: number): void => {
        const part = result.parts[index];
        if (!part) return;
        const audio = new Audio(`data:audio/wav;base64,${part.wavBase64}`);
        audioRef.current = audio;
        audio.onended = () => play(index + 1);
        void audio.play().catch(() => undefined);
      };
      play(0);
    } catch {
      setMessage(t('llm.朗读失败'));
    } finally {
      setBusy(false);
    }
  }, [busy, speakText, t]);

  // 停止朗读
  const stopSpeaking = useCallback(async () => {
    if (stoppingSpeak) return;
    setStoppingSpeak(true);
    audioRef.current?.pause();
    audioRef.current = null;
    await localLlmApi.voiceStopSpeaking().catch(() => undefined);
    setStoppingSpeak(false);
  }, [stoppingSpeak]);

  // 开始录音
  const startRecording = useCallback(async () => {
    if (recording) return;
    if (starting) return;
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        void (async () => {
          setTranscribing(true);
          setMessage(t('llm.正在识别…'));
          try {
            const wavBase64 = await blobToWavBase64(
              new Blob(chunksRef.current, { type: recorder.mimeType }),
            );
            const result = await localLlmApi.voiceTranscribe(wavBase64);
            if (result.ok) {
              setTranscript(result.text);
              setMessage(t('llm.识别完成'));
            } else {
              setMessage(result.error);
            }
          } catch {
            setMessage(t('llm.语音识别失败'));
          } finally {
            setTranscribing(false);
          }
        })();
      };
      recorder.start();
      setRecording(true);
      setTranscript('');
    } catch {
      setMessage(t('llm.无法访问麦克风'));
    } finally {
      setStarting(false);
    }
  }, [recording, starting, t]);

  // 停止录音并识别
  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    setRecording(false);
  }, []);

  return (
    <PageCanvas>
      <PageHeader>
        <HeadTitleBox>
          <Eyebrow>{t('llm.本机转写与朗读 · whisper.cpp + Soprano')}</Eyebrow>
          <ViewTitle>{t('llm.语音')}</ViewTitle>
          <MetaLine>{t('llm.语音转写（whisper.cpp）与朗读（llama-tts + Soprano）都在本机运行，左侧试转写、右侧试朗读。')}</MetaLine>
        </HeadTitleBox>
        <HeadActions>
          <ChipPill $tone={recording ? 'danger' : transcribing || busy ? 'warning' : 'neutral'}>
            {recording ? t('llm.正在录音') : transcribing ? t('llm.正在识别') : t('llm.就绪')}
          </ChipPill>
          <Button loading={refreshBusy} disabled={refreshBusy} onClick={() => void refresh()}>{t('llm.刷新状态')}</Button>
        </HeadActions>
      </PageHeader>
      {message ? <NoticeBar>{message}</NoticeBar> : null}
      <Card>
        <strong>{t('llm.资源状态')}</strong>
        <StatGrid>
          <div><dt>whisper-server</dt><dd>{status?.whisperServer ?? t('llm.未安装')}</dd></div>
          <div><dt>{t('llm.语音识别模型')}</dt><dd>{status?.whisperModel ?? t('llm.未安装')}</dd></div>
          <div><dt>llama-tts</dt><dd>{status?.ttsTool ?? t('llm.未找到')}</dd></div>
          <div><dt>{t('llm.TTS 模型')}</dt><dd>{status?.ttsModel ?? t('llm.未安装')}</dd></div>
          <div><dt>{t('llm.声学投影 mmproj')}</dt><dd>{status?.ttsVocoder ?? t('llm.未安装')}</dd></div>
        </StatGrid>
      </Card>
      <CardGrid>
        <SideStack>
          <Card>
            <strong>{t('llm.语音识别测试（转写）')}</strong>
            <Hint>{t('llm.用麦克风录一段话，停止后由本机 whisper-server 转写为文字。')}</Hint>
            <Row>
              {recording ? (
                <Button danger disabled={transcribing} onClick={stopRecording}>{t('llm.停止并识别')}</Button>
              ) : (
                <Button type="primary" loading={starting} disabled={starting} onClick={() => void startRecording()}>{t('llm.开始录音')}</Button>
              )}
            </Row>
            {transcript ? (
              <NoticeBar>
                {t('llm.识别结果：')} {transcript}
                <Button size="small" onClick={() => setSpeakText(transcript)}>{t('llm.填入朗读文本')}</Button>
              </NoticeBar>
            ) : null}
          </Card>
          <VoiceDownloadCard
            busy={busy}
            whisperFile={whisperFile}
            onWhisperFile={(value) => setWhisperFile(value)}
            onDownload={(what, label) => void download(what, label)}
            onCancel={() => void cancelDownload()}
          />
        </SideStack>
        <SideStack>
          <Card>
            <strong>{t('llm.朗读测试（TTS）')}</strong>
            <Input.TextArea rows={3} value={speakText} onChange={(event) => setSpeakText(event.target.value)} placeholder={t('llm.输入要朗读的文本')} />
            <Row>
              <Button type="primary" loading={busy} disabled={busy || !speakText.trim()} onClick={() => void speak()}>{t('llm.朗读')}</Button>
              <Button loading={stoppingSpeak} disabled={stoppingSpeak} onClick={() => void stopSpeaking()}>{t('llm.停止')}</Button>
            </Row>
          </Card>
          <VoiceSettingsCard settings={settings} busy={busy} onPatch={(patch) => setSettings((previous) => ({ ...previous, ...patch }))} onSave={() => void save()} />
        </SideStack>
      </CardGrid>
    </PageCanvas>
  );
}
