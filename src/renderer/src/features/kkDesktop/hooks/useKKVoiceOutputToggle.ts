import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useAIKKVoiceConfigGet,
  useAIKKVoiceToggle,
} from '../../../apis/ai/aiKK';

/** KK 语音播报开关参数 */
interface UseKKVoiceOutputToggleOptions {
  /** 状态文字变更 */
  onStatusTextChange: (text: string) => void;
}

/** KK 语音播报开关控制 */
interface KKVoiceOutputToggleControl {
  /** 是否开启语音播报 */
  enabled: boolean;
  /** 是否正在切换 */
  toggling: boolean;
  /** 工具栏状态文字 */
  statusText: string;
  /** 切换语音播报 */
  onToggle: () => void;
}

/** 使用 KK 语音播报开关 */
export const useKKVoiceOutputToggle = ({
  onStatusTextChange,
}: UseKKVoiceOutputToggleOptions): KKVoiceOutputToggleControl => {
  /** 是否开启 */
  const [enabled, setEnabled] = useState(false);
  /** 是否正在切换 */
  const [toggling, setToggling] = useState(false);
  /** 语音配置请求 */
  const [, getVoiceConfig] = useAIKKVoiceConfigGet();
  /** 语音切换请求 */
  const [, toggleVoice] = useAIKKVoiceToggle();
  /** 初始化请求引用 */
  const getVoiceConfigRef = useRef(getVoiceConfig);
  getVoiceConfigRef.current = getVoiceConfig;

  /** 初始化语音配置 */
  useEffect(() => {
    void getVoiceConfigRef.current().then((response) => {
      if (typeof response?.data?.enabled === 'boolean') {
        setEnabled(response.data.enabled);
      }
    });
  }, []);

  /** 切换语音播报 */
  const handleToggle = useCallback(async () => {
    const nextEnabled = !enabled;
    setToggling(true);
    onStatusTextChange(nextEnabled ? '正在开启语音' : '正在关闭语音');
    try {
      const response = await toggleVoice({ data: { enabled: nextEnabled } });
      const resolvedEnabled = response?.data?.enabled ?? nextEnabled;
      setEnabled(resolvedEnabled);
      onStatusTextChange(resolvedEnabled ? '语音已开启' : '语音已关闭');
    } catch {
      onStatusTextChange('语音切换失败');
    } finally {
      setToggling(false);
    }
  }, [enabled, onStatusTextChange, toggleVoice]);

  /** 工具栏状态文字 */
  const statusText = useMemo(() => {
    if (toggling) {
      return '切换中';
    }
    return enabled ? '关闭语音' : '开启语音';
  }, [enabled, toggling]);

  return {
    enabled,
    toggling,
    statusText,
    onToggle: () => {
      void handleToggle();
    },
  };
};
