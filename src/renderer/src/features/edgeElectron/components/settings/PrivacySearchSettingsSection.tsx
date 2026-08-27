import { Input, Switch } from 'antd';
import { memo, useCallback, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { SettingsCard } from './SettingsCard';
import { SettingsRow } from './SettingsRow';
import type { SettingsSectionProps } from './types';

// info 隐私搜索设置区组件
export const PrivacySearchSettingsSection = memo<SettingsSectionProps>(({
  settings,
  saving,
  onSettingsChange,
}) => {
  // info 更新云内容搜索开关
  const handleCloudSearchChange = useCallback(
    (checked: boolean) => onSettingsChange({ enableSearchSuggestions: checked }),
    [onSettingsChange],
  );

  // info 更新网络过滤开关
  const handleNetworkFilterChange = useCallback(
    (checked: boolean) => onSettingsChange({ networkFilterEnabled: checked }),
    [onSettingsChange],
  );

  // info 允许域名输入框本地草稿（失焦时提交）
  const [allowedDraft, setAllowedDraft] = useState<string | null>(null);

  // info 拒绝域名输入框本地草稿（失焦时提交）
  const [deniedDraft, setDeniedDraft] = useState<string | null>(null);

  // info 解析逗号/空格/换行分隔的域名字符串为数组
  const parseDomains = useCallback((text: string): string[] =>
    text.split(/[\s,;，；]+/).map((item) => item.trim()).filter(Boolean), []);

  // info 提交允许域名列表
  const commitAllowed = useCallback(() => {
    if (allowedDraft === null) return;
    onSettingsChange({ allowedDomains: parseDomains(allowedDraft) });
    setAllowedDraft(null);
  }, [allowedDraft, onSettingsChange, parseDomains]);

  // info 提交拒绝域名列表
  const commitDenied = useCallback(() => {
    if (deniedDraft === null) return;
    onSettingsChange({ deniedDomains: parseDomains(deniedDraft) });
    setDeniedDraft(null);
  }, [deniedDraft, onSettingsChange, parseDomains]);

  return (
    <SectionWrapper>
      <SectionTitle>隐私与安全</SectionTitle>
      <SettingsCard description="管理地址栏搜索时可使用的数据来源。" title="搜索权限">
        <SettingsRow
          title="云内容搜索"
          description="允许通过 nodeServer 代理搜索服务商获取云端搜索建议。关闭后只展示本地候选。"
          action={<Switch checked={settings.enableSearchSuggestions} disabled={saving} onChange={handleCloudSearchChange} />}
        />
      </SettingsCard>
      <SettingsCard description="限制 AI 浏览器助手可访问的网站域名。" title="AI 网络策略">
        <SettingsRow
          title="启用网络过滤"
          description="开启后 AI 打开或导航网页受下方域名列表约束。关闭时放行一切。"
          action={<Switch checked={settings.networkFilterEnabled} disabled={saving} onChange={handleNetworkFilterChange} />}
        />
        <DomainField>
          {/* info 域名标签 */}
          <DomainLabel>允许的域名（留空表示全部拒绝）</DomainLabel>
          {/* info 允许域名编辑：失焦提交 */}
          <Input
            size="small"
            disabled={saving || !settings.networkFilterEnabled}
            value={allowedDraft ?? settings.allowedDomains.join(', ')}
            placeholder="例如: example.com, *.example.org"
            onChange={(e) => setAllowedDraft(e.target.value)}
            onBlur={commitAllowed}
            onPressEnter={commitAllowed}
          />
        </DomainField>
        <DomainField>
          {/* info 域名标签 */}
          <DomainLabel>拒绝的域名（优先于允许列表）</DomainLabel>
          {/* info 拒绝域名编辑：失焦提交 */}
          <Input
            size="small"
            disabled={saving || !settings.networkFilterEnabled}
            value={deniedDraft ?? settings.deniedDomains.join(', ')}
            placeholder="例如: malicious.com"
            onChange={(e) => setDeniedDraft(e.target.value)}
            onBlur={commitDenied}
            onPressEnter={commitDenied}
          />
        </DomainField>
      </SettingsCard>
    </SectionWrapper>
  );
});

PrivacySearchSettingsSection.displayName = 'PrivacySearchSettingsSection';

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

// info 域名输入行容器
const DomainField = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 16px 12px;
`;

// info 域名标签
const DomainLabel = styled.span`
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
`;

