import { memo, useCallback, useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { processUrl } from '../../../edge/utils/urlUtils';
import { SettingsCard } from './SettingsCard';
import { SettingsRow } from './SettingsRow';
import type { SettingsSectionProps } from './types';

// info 起始页设置区组件
export const HomePageSettingsSection = memo<SettingsSectionProps>(({
  settings,
  saving,
  onSettingsChange,
}) => {
  // info 新标签默认地址输入值
  const [homeUrlInput, setHomeUrlInput] = useState(settings.homeUrl);

  // info 保存错误提示
  const [saveError, setSaveError] = useState('');

  // info 同步外部主页地址
  useEffect(() => {
    setHomeUrlInput(settings.homeUrl);
    setSaveError('');
  }, [settings.homeUrl]);

  // info 修改主页地址输入
  const handleHomeUrlChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setHomeUrlInput(event.target.value);
    setSaveError('');
  }, []);

  // info 保存主页地址
  const handleHomeUrlSave = useCallback(async () => {
    const nextUrl = processUrl(homeUrlInput);

    try {
      await onSettingsChange({ homeUrl: nextUrl });
      setHomeUrlInput(nextUrl);
      setSaveError('');
    } catch (error) {
      setHomeUrlInput(settings.homeUrl);
      setSaveError(error instanceof Error ? error.message : '保存失败，请检查地址后重试');
    }
  }, [homeUrlInput, onSettingsChange, settings.homeUrl]);

  return (
    <SectionWrapper>
      <SectionTitle>起始页面</SectionTitle>
      <SettingsCard description="新建标签页、首次打开窗口和主页按钮都会使用此地址。" title="新标签默认地址">
        <SettingsRow
          title="打开指定页面"
          description={`当前地址：${settings.homeUrl}`}
          action={(
            <InputWrapper>
              <InputGroup>
                <UrlInput value={homeUrlInput} onChange={handleHomeUrlChange} />
                <SaveButton disabled={saving} onClick={handleHomeUrlSave} type="button">
                  {saving ? '保存中' : '保存'}
                </SaveButton>
              </InputGroup>
              {saveError ? <ErrorText>{saveError}</ErrorText> : null}
            </InputWrapper>
          )}
        />
      </SettingsCard>
    </SectionWrapper>
  );
});

HomePageSettingsSection.displayName = 'HomePageSettingsSection';

// info 设置区容器
const SectionWrapper = styled.section`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 设置区标题
const SectionTitle = styled.h2`
  margin: 0;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.XXLarge};
  font-weight: 400;
`;

// info 输入区域
const InputWrapper = styled.div`
  width: 360px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 输入组合
const InputGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info 地址输入框
const UrlInput = styled.input`
  flex: 1;
  height: 36px;
  border: 1px solid ${Color.BorderColor};
  border-radius: 18px;
  padding: 0 14px;
  color: ${Color.BookmarkDrawerTextPrimary};
  background: ${Color.WhiteBg};
  font-size: ${FontSize.Small};
  outline: none;

  &:focus {
    border-color: ${Color.BookmarkDrawerFocus};
    box-shadow: 0 0 0 1px ${Color.BookmarkDrawerFocus};
  }
`;

// info 保存按钮
const SaveButton = styled.button`
  height: 36px;
  border: none;
  border-radius: 18px;
  padding: 0 18px;
  color: ${Color.White};
  background: ${Color.BookmarkDrawerFocus};
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

// info 错误提示
const ErrorText = styled.span`
  color: ${Color.Error};
  font-size: ${FontSize.Small};
`;
