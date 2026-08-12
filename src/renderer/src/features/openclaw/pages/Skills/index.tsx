/**
 * Skills 页面
 * 浏览和管理 AI 技能
 */
import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  SearchOutlined,
  AppstoreAddOutlined,
  CloseOutlined,
  ExclamationCircleOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { Button } from '../../components/ui/button';
import { useGatewayStore } from '../../stores/gateway';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { cn } from '../../lib/utils';
import { invokeIpc } from '../../lib/api-client';
import { useMessage } from '../../../../hooks/useMessage';
import type { Skill } from '../../types/skill';
import type { SourceFilter } from './types';
import { isTimeoutOrRateLimitError } from './utils/skill-helpers';
import { useSkillActions } from './hooks/useSkillActions';
import { SkillDetailDialog } from './components/SkillDetailDialog';
import { SkillInstallSheet } from './components/SkillInstallSheet';
import { SkillCardItem } from './components/SkillCard';

/* 技能页面主组件 */
export function Skills() {
  const { success, error, info, warning } = useMessage();
  const {
    skills,
    loading,
    error: skillsError,
    searchResults,
    searching,
    searchError,
    installing,
    refreshSkills,
    doSearch,
    doInstall,
    doUninstall,
    enableSkill,
    disableSkill,
    openSkillFolder,
    skillsDirPath,
    clawHubCapability,
  } = useSkillActions();

  /* 网关状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  const isGatewayRunning = gatewayStatus.state === 'running';

  /* 搜索关键词 */
  const [searchQuery, setSearchQuery] = useState('');
  /* 选中技能 */
  const [selectedSkill, setSelectedSkill] = useState<Skill | null>(null);
  /* 安装面板打开状态 */
  const [installSheetOpen, setInstallSheetOpen] = useState(false);
  /* 来源筛选 */
  const [selectedSource, setSelectedSource] = useState<SourceFilter>('all');
  /* 网关警告显示 */
  const [showGatewayWarning, setShowGatewayWarning] = useState(false);

  /* 网关警告延迟显示/隐藏 */
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (!isGatewayRunning) {
      timer = setTimeout(() => {
        setShowGatewayWarning(true);
      }, 1500);
    } else {
      timer = setTimeout(() => {
        setShowGatewayWarning(false);
      }, 0);
    }
    return () => clearTimeout(timer);
  }, [isGatewayRunning]);

  /* 安全技能列表 */
  const safeSkills = useMemo(() => (Array.isArray(skills) ? skills : []), [skills]);

  /* 过滤和排序后的技能列表 */
  const filteredSkills = useMemo(
    () =>
      safeSkills
        .filter((skill) => {
          const q = searchQuery.toLowerCase().trim();
          const matchesSearch =
            q.length === 0 ||
            skill.name.toLowerCase().includes(q) ||
            skill.description.toLowerCase().includes(q) ||
            skill.id.toLowerCase().includes(q) ||
            (skill.slug || '').toLowerCase().includes(q) ||
            (skill.author || '').toLowerCase().includes(q);

          let matchesSource = true;
          if (selectedSource === 'built-in') {
            matchesSource = !!skill.isBundled;
          } else if (selectedSource === 'marketplace') {
            matchesSource = !skill.isBundled;
          }

          return matchesSearch && matchesSource;
        })
        .sort((a, b) => {
          if (a.enabled && !b.enabled) return -1;
          if (!a.enabled && b.enabled) return 1;
          if (a.isCore && !b.isCore) return -1;
          if (!a.isCore && b.isCore) return 1;
          return a.name.localeCompare(b.name);
        }),
    [safeSkills, searchQuery, selectedSource],
  );

  /* 来源统计 */
  const sourceStats = useMemo(
    () => ({
      all: safeSkills.length,
      builtIn: safeSkills.filter((s) => s.isBundled).length,
      marketplace: safeSkills.filter((s) => !s.isBundled).length,
    }),
    [safeSkills],
  );

  /* 批量切换可见技能 */
  const bulkToggleVisible = useCallback(
    async (enable: boolean) => {
      const candidates = filteredSkills.filter(
        (skill) => !skill.isCore && skill.enabled !== enable,
      );
      if (candidates.length === 0) {
        info(enable ? '没有可启用的技能' : '没有可禁用的技能');
        return;
      }

      let succeeded = 0;
      for (const skill of candidates) {
        try {
          if (enable) {
            await enableSkill(skill.id);
          } else {
            await disableSkill(skill.id);
          }
          succeeded += 1;
        } catch {
          /* 继续处理下一个技能 */
        }
      }

      if (succeeded === candidates.length) {
        success(
          enable ? `已启用 ${succeeded} 个技能` : `已禁用 ${succeeded} 个技能`,
        );
        return;
      }
      warning(`部分成功: ${succeeded}/${candidates.length}`);
    },
    [disableSkill, enableSkill, filteredSkills, info, success, warning],
  );

  /* 切换单个技能启用/禁用 */
  const handleToggle = useCallback(
    async (skillId: string, enable: boolean) => {
      try {
        if (enable) {
          await enableSkill(skillId);
          success('已启用');
        } else {
          await disableSkill(skillId);
          success('已禁用');
        }
      } catch (err) {
        error(String(err));
      }
    },
    [enableSkill, disableSkill, success, error],
  );

  /* 是否有已安装的非内置技能 */
  const hasInstalledSkills = useMemo(
    () => safeSkills.some((s) => !s.isBundled),
    [safeSkills],
  );

  /* 打开技能总目录 */
  const handleOpenSkillsFolder = useCallback(async () => {
    try {
      const skillsDir = await invokeIpc<string>('openclaw:getSkillsDir');
      if (!skillsDir) {
        throw new Error('Skills directory not available');
      }
      const result = await invokeIpc<string>('shell:openPath', skillsDir);
      if (result) {
        if (
          result.toLowerCase().includes('no such file') ||
          result.toLowerCase().includes('not found') ||
          result.toLowerCase().includes('failed to open')
        ) {
          error('技能目录不存在');
        } else {
          throw new Error(result);
        }
      }
    } catch (err) {
      error('打开技能目录失败: ' + String(err));
    }
  }, [error]);

  /* 加载中状态 */
  if (loading) {
    return (
      <div className="flex flex-col -m-6 dark:bg-background h-full min-h-[600px] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  return (
    <div className="flex flex-col -m-6 dark:bg-background h-full min-h-[600px] overflow-hidden">
      <div className="w-full max-w-5xl mx-auto flex flex-col h-full p-10 pt-16">
        {/* 头部区域 */}
        <div className="flex flex-col md:flex-row md:items-start justify-between mb-6 shrink-0 gap-4">
          <div>
            <h1
              className="text-5xl md:text-6xl font-serif text-foreground mb-3 font-normal tracking-tight"
              style={{
                fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
              }}
            >
              技能
            </h1>
            <p className="text-[17px] text-foreground/70 font-medium">
              管理和安装 AI 技能
            </p>
          </div>

          <div className="flex items-center gap-3 md:mt-2">
            {hasInstalledSkills && (
              <button
                onClick={handleOpenSkillsFolder}
                className="hover:bg-muted transition-colors shrink-0 text-[13px] font-medium px-4 h-8 rounded-full border border-border flex items-center justify-center text-foreground/80 hover:text-foreground"
              >
                <FolderOpenOutlined style={{ fontSize: 16 }} className="mr-2" />
                打开目录
              </button>
            )}
          </div>
        </div>

        {/* 网关警告 */}
        {showGatewayWarning && (
          <div
            className="mb-6 p-4 rounded-xl flex items-center gap-3"
            style={{
              border: '1px solid #eab308',
              background: 'rgba(234, 179, 8, 0.25)',
              boxShadow: '0 0 20px rgba(234, 179, 8, 0.3)',
            }}
          >
            <ExclamationCircleOutlined
              style={{ fontSize: 20, color: '#fbbf24' }}
            />
            <span style={{ color: '#fbbf24' }} className="text-sm font-medium">
              网关未运行，技能功能可能不可用
            </span>
          </div>
        )}

        {/* ClawHub 市场不可达提示 */}
        {clawHubCapability && !clawHubCapability.canSearch && (
          <div
            className="mb-6 p-4 rounded-xl flex items-center gap-3"
            style={{
              border: '1px solid #eab308',
              background: 'rgba(234, 179, 8, 0.15)',
            }}
          >
            <ExclamationCircleOutlined
              style={{ fontSize: 20, color: '#fbbf24' }}
            />
            <span style={{ color: '#fbbf24' }} className="text-sm font-medium">
              {clawHubCapability.reason === 'clawhub-cli-not-configured'
                ? 'ClawHub CLI 未配置，市场搜索与安装不可用'
                : 'ClawHub 市场不可达，搜索与安装功能暂不可用'}
            </span>
          </div>
        )}

        {/* 子导航和操作栏 */}
        <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-border pb-4 mb-4 shrink-0 gap-4">
          <div className="flex items-center flex-wrap gap-4 text-[14px]">
            <div className="relative group flex items-center bg-muted rounded-full px-3 py-1.5 focus-within:bg-muted transition-colors border border-transparent focus-within:border-border mr-2">
              <SearchOutlined
                style={{ fontSize: 16 }}
                className="shrink-0 text-muted-foreground"
              />
              <input
                placeholder="搜索技能..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ml-2 bg-transparent outline-none w-28 md:w-40 font-normal placeholder:text-foreground/50 text-[13px] text-foreground"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-foreground/50 hover:text-foreground shrink-0 ml-1"
                >
                  <CloseOutlined style={{ fontSize: 14 }} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-6">
              <button
                onClick={() => setSelectedSource('all')}
                className={cn(
                  'font-medium transition-colors flex items-center gap-1.5',
                  selectedSource === 'all'
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                全部 ({sourceStats.all})
              </button>
              <button
                onClick={() => setSelectedSource('built-in')}
                className={cn(
                  'font-medium transition-colors flex items-center gap-1.5',
                  selectedSource === 'built-in'
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                内置 ({sourceStats.builtIn})
              </button>
              <button
                onClick={() => setSelectedSource('marketplace')}
                className={cn(
                  'font-medium transition-colors flex items-center gap-1.5',
                  selectedSource === 'marketplace'
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                市场 ({sourceStats.marketplace})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => bulkToggleVisible(true)}
              className="h-8 text-[13px] font-medium rounded-md px-3 border-border bg-transparent hover:bg-muted shadow-none"
            >
              启用全部
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => bulkToggleVisible(false)}
              className="h-8 text-[13px] font-medium rounded-md px-3 border-border bg-transparent hover:bg-muted shadow-none"
            >
              禁用全部
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setInstallSheetOpen(true)}
              className="h-8 text-[13px] font-medium rounded-md px-3 border-border bg-transparent hover:bg-muted shadow-none"
            >
              安装技能
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={refreshSkills}
              disabled={!isGatewayRunning}
              className="h-8 w-8 ml-1 rounded-md border-border bg-transparent hover:bg-muted shadow-none text-muted-foreground hover:text-foreground"
              title="刷新"
            >
              <ReloadOutlined
                style={{ fontSize: 16 }}
                className={cn(loading && 'animate-spin')}
              />
            </Button>
          </div>
        </div>

        {/* 内容区域 */}
        <div className="flex-1 overflow-y-auto pr-2 pb-10 min-h-0 -mr-2">
          {skillsError && (
            <div className="mb-4 p-4 rounded-xl border border-destructive/50 bg-destructive/10 text-destructive text-sm font-medium flex items-center gap-2">
              <ExclamationCircleOutlined
                style={{ fontSize: 20 }}
                className="shrink-0"
              />
              <span>
                {isTimeoutOrRateLimitError(skillsError)
                  ? `加载失败: ${skillsError}，技能目录: ${skillsDirPath}`
                  : skillsError}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1">
            {filteredSkills.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <AppstoreAddOutlined
                  style={{ fontSize: 40 }}
                  className="mb-4 opacity-50"
                />
                <p>{searchQuery ? '未找到匹配的技能' : '暂无可用技能'}</p>
              </div>
            ) : (
              filteredSkills.map((skill) => (
                <SkillCardItem
                  key={skill.id}
                  skill={skill}
                  onClick={setSelectedSkill}
                  onToggle={handleToggle}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* 安装技能面板 */}
      <SkillInstallSheet
        open={installSheetOpen}
        onOpenChange={setInstallSheetOpen}
        installedSkills={safeSkills}
        installing={installing}
        searchResults={searchResults}
        searching={searching}
        searchError={searchError}
        onSearch={doSearch}
        onInstall={doInstall}
        onUninstall={doUninstall}
        skillsDirPath={skillsDirPath}
      />

      {/* 技能详情弹窗 */}
      <SkillDetailDialog
        skill={selectedSkill}
        isOpen={!!selectedSkill}
        onClose={() => setSelectedSkill(null)}
        onToggle={(enabled) => {
          if (!selectedSkill) return;
          handleToggle(selectedSkill.id, enabled);
          setSelectedSkill({ ...selectedSkill, enabled });
        }}
        onUninstall={doUninstall}
        onOpenFolder={openSkillFolder}
      />
    </div>
  );
}

export default Skills;
