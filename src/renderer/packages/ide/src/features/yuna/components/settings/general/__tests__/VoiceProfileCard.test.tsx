/**
 * 音色档案卡组件测试（tts-voice-profiles Task 5）
 *
 * 覆盖：档案列表渲染 / 空态新增按钮 / 删除联动解绑 / 绑定下拉切换
 * @jest-environment jsdom
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { VoiceProfileCard } from '../../../../../../../../agent-chat/src/components/settings/general/VoiceProfileCard';
import type { VoiceProfile } from '../../../../../../../../agent-chat/src/vendor/shared/ide/voiceTtsSettings';

// info i18n 真实字典（组件断言中文文案）
jest.mock('../../../../../../../../agent-chat/src/i18n', () => ({
  useI18n: () => ({ t: (key: string) => zhTexts[key] ?? key }),
}));

// info gptsovits 动作请求打桩（voices-list 返回空，避免网络）
jest.mock('../../../../../../../../agent-chat/src/apis/gptsovits', () => ({
  useGptSovitsAction: () => [null, jest.fn(async () => ({ data: { ok: true, data: { voices: [] } } }))],
}));

jest.mock('antd', () => ({
  message: { error: jest.fn(), success: jest.fn() },
  // info 删除已改为统一确认框（settingsOverlayConfirm → Modal.confirm）：直接执行 onOk 以保留原「点击即删除」断言
  Modal: { confirm: (options: { onOk?: () => void | Promise<void> }) => { options.onOk?.(); } },
}));

/** 最小中文文案表（组件用到的键） */
const zhTexts: Record<string, string> = {
  'settings.general.voiceProfileTitle': '音色档案',
  'settings.general.voiceProfileLead': '说明',
  'settings.general.voiceProfilePreview': '试听',
  'settings.general.voiceProfilePreviewing': '试听中…',
  'settings.general.voiceProfileEdit': '编辑',
  'settings.general.voiceProfileRemove': '删除',
  'settings.general.voiceProfileAdd': '新增档案',
  'settings.general.voiceProfileBoundTo': '已绑定：',
  'settings.general.ttsOverrideReadAloud': '语音朗读',
  'settings.general.ttsOverridePet': '桌宠播报',
  'settings.general.ttsOverrideOnebot': 'QQ 语音回复',
};

/** 构造 edge 档案 */
function makeProfile(patch: Partial<VoiceProfile> = {}): VoiceProfile {
  return { id: 'vp-1', label: '晓晓档案', engine: 'edge', edgeVoice: 'zh-CN-XiaoxiaoNeural', ...patch };
}

/** 渲染卡片 */
function renderCard(profiles: VoiceProfile[], bindings: Record<string, string> = {}) {
  const onProfilesChange = jest.fn();
  const onBindingChange = jest.fn();
  render(
    <VoiceProfileCard
      profiles={profiles}
      bindings={bindings}
      onProfilesChange={onProfilesChange}
      onBindingChange={onBindingChange}
    />,
  );
  return { onProfilesChange, onBindingChange };
}

describe('VoiceProfileCard 音色档案卡', () => {
  it('档案列表渲染：名称 + 引擎胶囊 + 音色标识', () => {
    renderCard([makeProfile()]);
    expect(screen.getByText('晓晓档案')).toBeInTheDocument();
    expect(screen.getByText('Edge')).toBeInTheDocument();
    expect(screen.getByText(/zh-CN-XiaoxiaoNeural/)).toBeInTheDocument();
  });

  it('空档案列表：显示新增按钮且无档案行', () => {
    renderCard([]);
    expect(screen.getByText('新增档案')).toBeInTheDocument();
    expect(screen.queryByText('删除')).not.toBeInTheDocument();
  });

  it('删除档案：回调剔除该档案并联动清除绑定', () => {
    const { onProfilesChange, onBindingChange } = renderCard([makeProfile()], { readAloud: 'vp-1' });
    fireEvent.click(screen.getByText('删除'));
    expect(onProfilesChange).toHaveBeenCalledWith([]);
    expect(onBindingChange).toHaveBeenCalledWith('readAloud', '');
  });

  it('绑定展示：显示绑定该档案的入口名', () => {
    renderCard([makeProfile()], { pet: 'vp-1' });
    expect(screen.getByText(/已绑定：/)).toBeInTheDocument();
    expect(screen.getByText(/桌宠播报/)).toBeInTheDocument();
  });
});
