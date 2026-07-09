// info 已安装 Skills 管理子页面
// info 分区展示：OpenClaw 内置 Skills + 自定义安装 Skills
import React, { useState, useCallback } from 'react';
import { Button, Radio, Empty, message, Tooltip } from 'antd';
import {
  ReloadOutlined,
  FolderOpenOutlined,
  SafetyCertificateOutlined,
  AppstoreAddOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { InstalledSkillCard } from './InstalledSkillCard';
import { SkillConfigModal } from './SkillConfigModal';
import { useSkillUninstall } from '../../../../openclaw/apis/skill';
import type { InstalledFilter } from '../types';
import type { SkillItem } from '../../../../../apis/aiRuntime/skillManager';

// info 页面容器
const ViewWrapper = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
`;

// info 顶部操作栏（筛选 + 操作按钮）
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 32px 12px;
  gap: 16px;
`;

// info 筛选按钮组
const FilterGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 右侧操作区
const ToolbarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 统计文本
const CountText = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin-left: 12px;
`;

// info 区域标题
const SectionTitle = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px 32px 8px;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  flex-shrink: 0;
`;

// info 区域标题图标
const SectionIcon = styled.span`
  font-size: 18px;
`;

// info 区域统计
const SectionCount = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  color: ${Color.TextDesc};
  margin-left: 4px;
`;

// info 继承关闭提示
const InheritDisabledBanner = styled.div`
  margin: 8px 32px;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px dashed ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${FontSize.Medium};
  color: ${Color.TextDesc};
  flex-shrink: 0;
`;

// info 卡片列表容器
const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 32px 16px;

`;

// info 空状态容器
const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 20px 32px;
  gap: 8px;
`;

// info 错误容器
const ErrorBanner = styled.div`
  margin: 0 32px 12px;
  padding: 12px 16px;
  border-radius: 12px;
  background: ${Color.BackgroundRed};
  border: 1px solid ${Color.Error};
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextRed};
  flex-shrink: 0;
`;

// info SkillInstalledView 组件 Props
interface SkillInstalledViewProps {
  // info 继承开关状态
  inheritOpenclaw: boolean;
  // info OpenClaw 内置 Skills
  bundledSkills: SkillItem[];
  // info 自定义安装 Skills
  customSkills: SkillItem[];
  // info 筛选后的自定义列表
  filteredCustomSkills: SkillItem[];
  // info 当前筛选
  selectedFilter: InstalledFilter;
  // info 筛选变化回调
  onFilterChange: (filter: InstalledFilter) => void;
  // info 加载状态
  loading: boolean;
  // info 错误信息
  error: string | null;
  // info 刷新回调
  onRefresh: () => void;
  // info 启用 Skill
  onEnable: (slug: string) => Promise<void>;
  // info 禁用 Skill
  onDisable: (slug: string) => Promise<void>;
}

// info 筛选选项（仅自定义区有意义）
const FILTER_OPTIONS: Array<{ value: InstalledFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'enabled', label: '已启用' },
  { value: 'hasUpdate', label: '有更新' },
];

// info 已安装 Skills 管理子页面组件
export const SkillInstalledView: React.FC<SkillInstalledViewProps> = ({
  inheritOpenclaw,
  bundledSkills,
  customSkills,
  filteredCustomSkills,
  selectedFilter,
  onFilterChange,
  loading,
  error,
  onRefresh,
  onEnable,
  onDisable,
}) => {
  // info 切换启用/禁用
  const handleToggle = useCallback(
    async (slug: string, enabled: boolean) => {
      try {
        if (enabled) {
          await onEnable(slug);
          message.success('已启用');
        } else {
          await onDisable(slug);
          message.success('已禁用');
        }
      } catch (err) {
        message.error(String(err));
      }
    },
    [onEnable, onDisable],
  );

  // info 配置弹窗
  const [configSkill, setConfigSkill] = useState<SkillItem | null>(null);

  // info 卸载 API
  const [, uninstallFetch] = useSkillUninstall();

  // info 配置
  const handleConfig = useCallback((skill: SkillItem) => {
    setConfigSkill(skill);
  }, []);

  // info 卸载
  const handleUninstall = useCallback(
    async (slug: string) => {
      try {
        await uninstallFetch({ data: { slug } });
        message.success('卸载成功');
        onRefresh();
      } catch (err) {
        message.error(`卸载失败: ${String(err)}`);
      }
    },
    [uninstallFetch, onRefresh],
  );

  // info 更新（暂提示）
  const handleUpdate = useCallback((skill: SkillItem) => {
    message.info(`更新功能即将上线: ${skill.name}`);
  }, []);

  // info 打开目录
  const handleOpenFolder = useCallback(async () => {
    try {
      const skillsDir = await window.electron.ipcRenderer.invokeMessage(
        'openclaw:getSkillsDir',
      ) as string;
      if (skillsDir) {
        await window.electron.ipcRenderer.invokeMessage(
          'shell:openPath',
          [skillsDir],
        );
      }
    } catch {
      message.info('打开目录功能需要主进程支持');
    }
  }, []);

  // info 筛选变化处理
  const handleFilterChange = useCallback(
    (e: unknown) => {
      const value = (e as { target: { value: InstalledFilter } }).target.value;
      onFilterChange(value);
    },
    [onFilterChange],
  );

  // info 统计信息
  const bundledEnabledCount = bundledSkills.filter((s) => s.enabled).length;
  const customEnabledCount = customSkills.filter((s) => s.enabled).length;
  const customUpdateCount = customSkills.filter((s) => s.hasUpdate).length;

  return (
    <ViewWrapper>
      {/* 顶部操作栏 */}
      <Toolbar>
        <FilterGroup>
          <Radio.Group
            value={selectedFilter}
            onChange={handleFilterChange}
            optionType="button"
            buttonStyle="solid"
            size="small"
          >
            {FILTER_OPTIONS.map((opt) => (
              <Radio.Button key={opt.value} value={opt.value}>
                {opt.label}
              </Radio.Button>
            ))}
          </Radio.Group>
          <CountText>
            共 {customSkills.length} 个自定义（{customEnabledCount} 已启用
            {customUpdateCount > 0 && `，${customUpdateCount} 有更新`}）
          </CountText>
        </FilterGroup>

        <ToolbarActions>
          <Tooltip title="刷新列表">
            <Button
              size="small"
              icon={<ReloadOutlined spin={loading} />}
              onClick={onRefresh}
            >
              刷新
            </Button>
          </Tooltip>
          <Tooltip title="打开 Skills 目录">
            <Button
              size="small"
              icon={<FolderOpenOutlined />}
              onClick={handleOpenFolder}
            >
              打开目录
            </Button>
          </Tooltip>
        </ToolbarActions>
      </Toolbar>

      {/* 错误提示 */}
      {error && (
        <ErrorBanner>
          <span>⚠ {error}</span>
        </ErrorBanner>
      )}

      {/* 加载中 */}
      {loading ? (
        <EmptyWrapper>
          <Empty description="加载中..." />
        </EmptyWrapper>
      ) : (
        <>
          {/* ══════════ OpenClaw 内置 Skills ══════════ */}
          <SectionTitle>
            <SectionIcon>
              <SafetyCertificateOutlined
                style={{ color: Color.Primary }}
              />
            </SectionIcon>
            OpenClaw 内置 Skills
            <SectionCount>
              ({bundledSkills.length} 个，{bundledEnabledCount} 已启用)
            </SectionCount>
          </SectionTitle>

          {!inheritOpenclaw ? (
            <InheritDisabledBanner>
              内置 Skills 已暂停 — 请在顶部启用「继承 OpenClaw 内置 Skills」开关
            </InheritDisabledBanner>
          ) : bundledSkills.length === 0 ? (
            <EmptyWrapper>
              <Empty description="暂无内置 Skills" />
            </EmptyWrapper>
          ) : (
            <CardList>
              {bundledSkills.map((skill) => (
                <InstalledSkillCard
                  key={skill.slug}
                  skill={skill}
                  onToggle={handleToggle}
                  onUninstall={handleUninstall}
                  onUpdate={handleUpdate}
                  onOpenFolder={handleOpenFolder}
                  onConfig={handleConfig}
                />
              ))}
            </CardList>
          )}

          {/* ══════════ 自定义安装 Skills ══════════ */}
          <SectionTitle>
            <SectionIcon>
              <AppstoreAddOutlined
                style={{ color: Color.Primary }}
              />
            </SectionIcon>
            自定义安装 Skills
            <SectionCount>
              ({customSkills.length} 个)
            </SectionCount>
          </SectionTitle>

          {customSkills.length === 0 ? (
            <EmptyWrapper>
              <Empty
                description={
                  selectedFilter !== 'all'
                    ? '当前筛选条件下无匹配 Skill'
                    : '尚未安装任何 Skill，请前往「发现」页面浏览安装'
                }
              />
            </EmptyWrapper>
          ) : filteredCustomSkills.length === 0 ? (
            <EmptyWrapper>
              <Empty description="当前筛选条件下无匹配 Skill" />
            </EmptyWrapper>
          ) : (
            <CardList>
              {filteredCustomSkills.map((skill) => (
                <InstalledSkillCard
                  key={skill.slug}
                  skill={skill}
                  onToggle={handleToggle}
                  onUninstall={handleUninstall}
                  onUpdate={handleUpdate}
                  onOpenFolder={handleOpenFolder}
                  onConfig={handleConfig}
                />
              ))}
            </CardList>
          )}
        </>
      )}

      {/* 配置弹窗 */}
      {configSkill && (
        <SkillConfigModal
          open={!!configSkill}
          skill={configSkill}
          onClose={() => setConfigSkill(null)}
          onSaved={onRefresh}
        />
      )}
    </ViewWrapper>
  );
};
