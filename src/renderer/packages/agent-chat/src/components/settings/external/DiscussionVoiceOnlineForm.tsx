/**
 * 「生效配置」在线表单：按 kind 渲染 stt/tts 字段组 + 测试连接按钮。
 * 测试连接请求期间强制 loading；stt 回显转写文本、tts 取音频 base64 直接试听。
 */
import { useCallback, useState } from 'react';

import type {
  DiscussionSttSettings,
  DiscussionTtsSettings,
} from '../../../vendor/shared/ide/discussionVoiceSettings';
import { useI18n } from '../../../i18n';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import { DiscussionVoiceSttFields, DiscussionVoiceTtsFields } from './DiscussionVoiceOnlineFields';

/** stt 测试连接请求体 */
interface SttTestBody {
  /** 固定为 stt */
  kind: 'stt';
  /** 在线协议 */
  protocol: string;
  /** 服务地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型名 */
  model: string;
  /** 识别语言 */
  language: string;
}

/** tts 测试连接请求体 */
interface TtsTestBody {
  /** 固定为 tts */
  kind: 'tts';
  /** 服务地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型名 */
  model: string;
  /** 音色 */
  voice: string;
  /** 语速 */
  speed: number;
}

/** 测试连接响应体（stt 返回转写文本 / tts 返回音频 base64） */
interface VoiceTestResponse {
  /** 是否成功 */
  ok?: boolean;
  /** stt 转写文本 */
  text?: string;
  /** tts 音频 base64 */
  audioBase64?: string;
  /** 失败原因 */
  error?: string;
}

/** 在线表单属性 */
interface Props {
  /** 配置种类 */
  kind: 'stt' | 'tts';
  /** stt 在线配置 */
  stt: DiscussionSttSettings;
  /** tts 在线配置 */
  tts: DiscussionTtsSettings;
  /** stt 字段变更 */
  onSttChange: (next: DiscussionSttSettings) => void;
  /** tts 字段变更 */
  onTtsChange: (next: DiscussionTtsSettings) => void;
}

/**
 * 「生效配置」在线表单
 */
export function DiscussionVoiceOnlineForm({ kind, stt, tts, onSttChange, onTtsChange }: Props) {
  const { t } = useI18n();
  // info 测试结果文案：stt 成功显示转写文本，tts 成功无文案（直接播放）
  const [testResult, setTestResult] = useState('');
  const [testFailed, setTestFailed] = useState(false);
  // info 手动触发的测试连接请求；loading 期间按钮禁用
  const [testState, runTest] = useRequest<VoiceTestResponse, SttTestBody | TtsTestBody>(
    { url: NodeIPCServerUrl.AiDiscussionVoiceTest, method: 'post' },
    { manual: true },
  );
  /** 测试请求进行中 */
  const testing = testState.loading;

  /** 点击测试连接：stt 请求转写回显，tts 取音频 base64 直接试听 */
  const handleTest = useCallback(() => {
    setTestResult('');
    setTestFailed(false);
    const body: SttTestBody | TtsTestBody =
      kind === 'stt'
        ? {
            kind: 'stt',
            protocol: stt.protocol,
            baseUrl: stt.baseUrl,
            apiKey: stt.apiKey,
            model: stt.model,
            language: stt.language,
          }
        : {
            kind: 'tts',
            baseUrl: tts.baseUrl,
            apiKey: tts.apiKey,
            model: tts.model,
            voice: tts.voice,
            speed: tts.speed,
          };
    runTest({ data: body })
      .then((response) => {
        const payload = response?.data;
        if (!payload || payload.ok === false) {
          setTestFailed(true);
          setTestResult(payload?.error ?? t('settings.externalCalls.discussionVoiceTestFail'));
          return;
        }
        if (kind === 'stt') {
          setTestResult(payload.text ?? '');
          return;
        }
        if (payload.audioBase64) {
          try {
            void new Audio(`data:audio/mp3;base64,${payload.audioBase64}`).play();
            setTestResult('');
          } catch {
            setTestFailed(true);
            setTestResult(t('settings.externalCalls.discussionVoiceTestFail'));
          }
          return;
        }
        setTestFailed(true);
        setTestResult(t('settings.externalCalls.discussionVoiceTestFail'));
      })
      .catch((err: unknown) => {
        setTestFailed(true);
        setTestResult(err instanceof Error ? err.message : String(err));
      });
  }, [kind, stt, tts, runTest, t]);

  return (
    <div className="ref-discussion-voice-form">
      {kind === 'stt' ? (
        <DiscussionVoiceSttFields stt={stt} onChange={onSttChange} />
      ) : (
        <DiscussionVoiceTtsFields tts={tts} onChange={onTtsChange} />
      )}
      <div className="ref-discussion-voice-actions">
        <button
          type="button"
          className="ref-discussion-voice-test-btn"
          disabled={testing}
          onClick={handleTest}
        >
          {testing
            ? `${t('settings.externalCalls.discussionVoiceTestConn')}…`
            : t('settings.externalCalls.discussionVoiceTestConn')}
        </button>
        {testResult ? (
          <span
            className={
              testFailed
                ? 'ref-discussion-voice-result--fail'
                : 'ref-discussion-voice-result--ok'
            }
          >
            {testResult}
          </span>
        ) : null}
      </div>
    </div>
  );
}
