// info 已安装 Skill 卡片组件
// info 展示已安装 Skill 的状态信息和操作按钮
import React, { useCallback } from 'react';
import { Button, Switch, Tag, Tooltip, Popconfirm } from 'antd';
import {
  DeleteOutlined,
  SyncOutlined,
  FolderOpenOutlined,
  ExclamationCircleOutlined,
  SettingOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { SkillItem } from '../../../../../apis/aiRuntime/skillManager';

// info 卡片容器（行式布局）
const CardWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(10px);
  transition: all 0.2s ease;
  gap: 16px;

  &:hover {
    border-color: ${Color.BorderPrimary};
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  }
`;

// info 左侧信息区
const InfoSection = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex: 1;
  overflow: hidden;
  min-width: 0;
`;

// info Skill 图标
const SkillIcon = styled.div`
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColorTwo};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
`;

// info 文字信息区
const TextSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  overflow: hidden;
  min-width: 0;
`;

// info 名称行
const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info Skill 名称
const SkillName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 版本号
const VersionText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  white-space: nowrap;
`;

// info 描述
const Description = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.4;
`;

// info 元数据行
const MetaRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  flex-wrap: wrap;
`;

// info 右侧操作区
const ActionsSection = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
`;

// info 更新徽标
const UpdateBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 10px;
  background: ${Color.Warning};
  color: #fff;
  font-size: 11px;
  font-weight: ${FontWeight.Medium};
`;

// info 格式化安装时间
function formatInstallTime(timestamp?: number): string {
  if (!timestamp) return '未知';
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// info 来源 Tag 元信息
interface SourceTagMeta {
  // info Tag 显示文案
  label: string;
  // info Tag 颜色（antd 预设色）
  color: string;
}

// info 根据 source 字段返回来源 Tag 元信息
// info managed = YuanX 预装（第三方/自研技能，部署到 ~/.openclaw/skills/）
// info bundled = OpenClaw 内置（子模块自带，如 skill-creator）
// info installed = 用户自装（不显示来源 Tag）
function getSourceTagMeta(source: SkillItem['source']): SourceTagMeta | null {
  switch (source) {
    case 'managed':
      return { label: 'YuanX 预装', color: 'blue' };
    case 'bundled':
      return { label: 'OpenClaw 内置', color: 'purple' };
    default:
      return null;
  }
}

// info InstalledSkillCard 组件 Props
interface InstalledSkillCardProps {
  // info Skill 数据
  skill: SkillItem;
  // info 切换启用状态
  onToggle: (slug: string, enabled: boolean) => void;
  // info 卸载回调
  onUninstall: (slug: string) => void;
  // info 配置回调
  onConfig: (skill: SkillItem) => void;
  // info 更新回调
  onUpdate: (skill: SkillItem) => void;
  // info 打开目录回调
  onOpenFolder: (skill: SkillItem) => void;
  // info 查看详情回调（文件树 + 文件内容）
  onDetail: (skill: SkillItem) => void;
}

// info 已安装 Skill 卡片组件
export const InstalledSkillCard: React.FC<InstalledSkillCardProps> = ({
  skill,
  onToggle,
  onUninstall,
  onUpdate,
  onOpenFolder,
  onConfig,
  onDetail,
}) => {
  // info 切换启用状态
  const handleToggle = useCallback(
    (checked: boolean) => {
      onToggle(skill.slug, checked);
    },
    [skill.slug, onToggle],
  );

  // info 卸载确认
  const handleUninstall = useCallback(() => {
    onUninstall(skill.slug);
  }, [skill.slug, onUninstall]);

  // info 点击更新
  const handleUpdate = useCallback(() => {
    onUpdate(skill);
  }, [skill, onUpdate]);

  // info 打开目录
  const handleOpenFolder = useCallback(() => {
    onOpenFolder(skill);
  }, [skill, onOpenFolder]);

  // info 配置
  const handleConfig = useCallback(() => {
    onConfig(skill);
  }, [skill, onConfig]);

  // info 查看详情
  const handleDetail = useCallback(() => {
    onDetail(skill);
  }, [skill, onDetail]);

  // info 是否为 YuanX 预装（不可切换/不可配置/不可卸载）
  const isLocked = skill.source === 'managed';

  // info 是否可卸载（仅用户自装可卸载）
  const canUninstall = skill.source === 'installed';

  // info 来源 Tag 元信息（区分 YuanX 预装 / OpenClaw 内置）
  const sourceTag = getSourceTagMeta(skill.source);

  return (
    <CardWrapper>
      {/* 左侧信息 */}
      <InfoSection>
        <SkillIcon>{skill.icon || '🧩'}</SkillIcon>
        <TextSection>
          <NameRow>
            <SkillName>{skill.name}</SkillName>
            {skill.version && <VersionText>v{skill.version}</VersionText>}
            {sourceTag && (
              <Tag color={sourceTag.color} style={{ margin: 0, fontSize: 10 }}>
                {sourceTag.label}
              </Tag>
            )}
          </NameRow>
          <Description>{skill.description || '暂无描述'}</Description>
          <MetaRow>
            {skill.installMethod && (
              <span>安装方式: {skill.installMethod}</span>
            )}
            {skill.installedAt !== undefined && (
              <span>安装时间: {formatInstallTime(skill.installedAt)}</span>
            )}
            {skill.author && <span>@{skill.author}</span>}
          </MetaRow>
        </TextSection>
      </InfoSection>

      {/* 右侧操作 */}
      <ActionsSection>
        {/* 有更新徽标 */}
        {skill.hasUpdate && (
          <Tooltip title="有新版本可用">
            <UpdateBadge>
              <ExclamationCircleOutlined style={{ fontSize: 10 }} />
              有更新
            </UpdateBadge>
          </Tooltip>
        )}

        {/* 启用开关 */}
        <Tooltip
          title={
            isLocked ? '预装 Skill 不可禁用' : skill.enabled ? '禁用' : '启用'
          }
        >
          <Switch
            size="small"
            checked={skill.enabled}
            disabled={isLocked}
            onChange={handleToggle}
          />
        </Tooltip>

        {/* 更新按钮 */}
        {skill.hasUpdate && (
          <Tooltip title="更新到最新版本">
            <Button
              size="small"
              type="link"
              icon={<SyncOutlined />}
              onClick={handleUpdate}
            >
              更新
            </Button>
          </Tooltip>
        )}

        {/* 查看详情 */}
        <Tooltip title="查看详情（文件列表）">
          <Button
            size="small"
            type="link"
            icon={<EyeOutlined />}
            onClick={handleDetail}
          />
        </Tooltip>

        {/* 打开目录 */}
        <Tooltip title="打开 Skill 目录">
          <Button
            size="small"
            type="link"
            icon={<FolderOpenOutlined />}
            onClick={handleOpenFolder}
          />
        </Tooltip>

        {/* 配置 */}
        {!isLocked && (
          <Tooltip title="配置（API Key / 环境变量）">
            <Button
              size="small"
              type="link"
              icon={<SettingOutlined />}
              onClick={handleConfig}
            />
          </Tooltip>
        )}

        {/* 卸载 */}
        {canUninstall ? (
          <Popconfirm
            title="确认卸载"
            description={`确定要卸载 ${skill.name} 吗？`}
            onConfirm={handleUninstall}
            okText="确认"
            cancelText="取消"
          >
            <Tooltip title="卸载">
              <Button
                size="small"
                type="link"
                danger
                icon={<DeleteOutlined />}
              />
            </Tooltip>
          </Popconfirm>
        ) : (
          <Tooltip title="内置 Skill 不可卸载">
            <Button
              size="small"
              type="link"
              disabled
              icon={<DeleteOutlined />}
            />
          </Tooltip>
        )}
      </ActionsSection>
    </CardWrapper>
  );
};
