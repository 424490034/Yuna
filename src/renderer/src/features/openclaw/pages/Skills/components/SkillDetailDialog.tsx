/**
 * 技能详情弹窗组件
 * 展示技能详细信息、配置 API 密钥和环境变量
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  LockOutlined,
  PlusOutlined,
  KeyOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  GlobalOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Badge } from '../../../components/ui/badge';
import { Drawer } from '../../../../../components/Drawer';
import {
  useSkillsStore,
  type GatewaySkillsStatusResult,
} from '../../../stores/skills';
import { invokeIpc } from '../../../lib/api-client';
import { useMessage } from '../../../../../hooks/useMessage';
import { useSkillOpenReadme } from '../../../apis/skill';
import { combineSkillsData } from '../../../utils/skill-transform';
import { useSkillClawHubList, useSkillConfigGet } from '../../../apis/skill';
import { cn } from '../../../lib/utils';
import type { Skill } from '../../../types/skill';
import type { EnvVarItem } from '../types';
import { resolveSkillSourceLabel } from '../utils/skill-helpers';
import { SkillFilesPreview } from './SkillFilesPreview';

/* 详情弹窗属性 */
interface SkillDetailDialogProps {
  /* 当前选中的技能 */
  skill: Skill | null;
  /* 是否打开 */
  isOpen: boolean;
  /* 关闭回调 */
  onClose: () => void;
  /* 切换启用/禁用回调 */
  onToggle: (enabled: boolean) => void;
  /* 卸载回调 */
  onUninstall?: (slug: string) => void;
  /* 打开文件夹回调 */
  onOpenFolder?: (skill: Skill) => Promise<void> | void;
}

/* 技能详情弹窗组件 */
export function SkillDetailDialog({
  skill,
  isOpen,
  onClose,
  onToggle,
  onUninstall,
  onOpenFolder,
}: SkillDetailDialogProps) {
  const { success, error } = useMessage();
  /* 用于刷新技能列表的 API hooks */
  const [, skillClawHubListFetch] = useSkillClawHubList();
  const [, skillConfigGetFetch] = useSkillConfigGet();
  const fetchSkillsFromGateway = useSkillsStore(
    (s) => s.fetchSkillsFromGateway,
  );
  const setSkills = useSkillsStore((s) => s.setSkills);
  const skills = useSkillsStore((s) => s.skills);
  const [, skillOpenReadmeFetch] = useSkillOpenReadme();

  /* 使用 useRef 存储 fetch 函数引用 */
  const skillClawHubListFetchRef = useRef(skillClawHubListFetch);
  skillClawHubListFetchRef.current = skillClawHubListFetch;
  const skillConfigGetFetchRef = useRef(skillConfigGetFetch);
  skillConfigGetFetchRef.current = skillConfigGetFetch;
  const fetchSkillsFromGatewayRef = useRef<
    () => Promise<GatewaySkillsStatusResult | null>
  >(fetchSkillsFromGateway);
  fetchSkillsFromGatewayRef.current = fetchSkillsFromGateway;
  const setSkillsRef = useRef(setSkills);
  setSkillsRef.current = setSkills;
  const skillsRef = useRef(skills);
  skillsRef.current = skills;

  /* 环境变量列表 */
  const [envVars, setEnvVars] = useState<EnvVarItem[]>([]);
  /* API 密钥 */
  const [apiKey, setApiKey] = useState('');
  /* 保存中状态 */
  const [isSaving, setIsSaving] = useState(false);

  /* 从技能初始化配置 */
  useEffect(() => {
    if (!skill) return;

    /* 初始化 API Key */
    if (skill.config?.apiKey) {
      setApiKey(String(skill.config.apiKey));
    } else {
      setApiKey('');
    }

    /* 初始化环境变量 */
    if (skill.config?.env) {
      const vars = Object.entries(skill.config.env).map(([key, value]) => ({
        key,
        value: String(value),
      }));
      setEnvVars(vars);
    } else {
      setEnvVars([]);
    }
  }, [skill]);

  /* 打开 ClawHub 页面 */
  const handleOpenClawhub = useCallback(async () => {
    if (!skill?.slug) return;
    await invokeIpc('shell:openExternal', `https://clawhub.ai/s/${skill.slug}`);
  }, [skill?.slug]);

  /* 打开编辑器/手册 */
  const handleOpenEditor = useCallback(async () => {
    if (!skill?.id) return;
    try {
      const result = await skillOpenReadmeFetch({
        data: {
          skillId: skill.id,
          slug: skill.slug,
          baseDir: skill.baseDir,
        },
      });
      if (!result.data?.success) {
        error(result.data?.error || '打开编辑器失败');
        return;
      }
      success('已打开编辑器');
    } catch (err) {
      error('打开编辑器失败: ' + String(err));
    }
  }, [
    skill?.id,
    skill?.slug,
    skill?.baseDir,
    skillOpenReadmeFetch,
    success,
    error,
  ]);

  /* 复制路径 */
  const handleCopyPath = useCallback(async () => {
    if (!skill?.baseDir) return;
    try {
      await navigator.clipboard.writeText(skill.baseDir);
      success('路径已复制');
    } catch (err) {
      error('复制路径失败: ' + String(err));
    }
  }, [skill?.baseDir, success, error]);

  /* 添加环境变量 */
  const handleAddEnv = useCallback(() => {
    setEnvVars((prev) => [...prev, { key: '', value: '' }]);
  }, []);

  /* 更新环境变量 */
  const handleUpdateEnv = useCallback(
    (index: number, field: 'key' | 'value', value: string) => {
      setEnvVars((prev) => {
        const newVars = [...prev];
        newVars[index] = { ...newVars[index], [field]: value };
        return newVars;
      });
    },
    [],
  );

  /* 移除环境变量 */
  const handleRemoveEnv = useCallback((index: number) => {
    setEnvVars((prev) => {
      const newVars = [...prev];
      newVars.splice(index, 1);
      return newVars;
    });
  }, []);

  /* 刷新技能列表（保存配置后） */
  const refreshSkillsAfterSave = useCallback(async () => {
    try {
      const gatewayResult = await fetchSkillsFromGatewayRef.current();
      const clawhubResponse = await skillClawHubListFetchRef.current();
      const configResponse = await skillConfigGetFetchRef.current();
      const combined = combineSkillsData({
        gatewaySkills: gatewayResult?.skills,
        clawhubResults: clawhubResponse?.data?.results,
        configResult: configResponse?.data ?? {},
        currentSkills: skillsRef.current,
      });
      setSkillsRef.current(combined);
    } catch (err) {
      console.error('刷新技能列表失败:', err);
    }
  }, []);

  /* 保存配置 */
  const handleSaveConfig = useCallback(async () => {
    if (isSaving || !skill) return;
    setIsSaving(true);
    try {
      /* 构建环境变量对象，过滤空键 */
      const envObj = envVars.reduce(
        (acc, curr) => {
          const key = curr.key.trim();
          const value = curr.value.trim();
          if (key) {
            acc[key] = value;
          }
          return acc;
        },
        {} as Record<string, string>,
      );

      /* 使用 IPC 直接保存配置 */
      const result = (await invokeIpc<{ success: boolean; error?: string }>(
        'skill:updateConfig',
        {
          skillKey: skill.id,
          apiKey: apiKey || '',
          env: envObj,
        },
      )) as { success: boolean; error?: string };

      if (!result.success) {
        throw new Error(result.error || 'Unknown error');
      }

      /* 保存后刷新技能列表以获取最新配置 */
      await refreshSkillsAfterSave();

      success('配置已保存');
    } catch (err) {
      error('保存失败: ' + String(err));
    } finally {
      setIsSaving(false);
    }
  }, [
    isSaving,
    skill,
    envVars,
    apiKey,
    refreshSkillsAfterSave,
    success,
    error,
  ]);

  if (!skill) return null;

  return (
    <Drawer
      open={isOpen}
      placement="right"
      width={450}
      onClose={onClose}
      isClose
      styles={{
        body: {
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          background: 'hsl(var(--card))',
        },
        content: {
          background: 'hsl(var(--card))',
        },
      }}
    >
        {/* 可滚动内容区 */}
        <div className="flex-1 overflow-y-auto px-8 py-10">
          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 flex items-center justify-center rounded-full bg-card border border-border shrink-0 mb-4 relative shadow-sm">
              <span className="text-3xl">{skill.icon || '🔧'}</span>
              {skill.isCore && (
                <div className="absolute -bottom-1 -right-1 bg-card rounded-full p-1 shadow-sm border border-border">
                  <LockOutlined
                    style={{ fontSize: 12 }}
                    className="text-muted-foreground shrink-0"
                  />
                </div>
              )}
            </div>
            <h2 className="text-[28px] font-serif text-foreground font-normal mb-3 text-center tracking-tight">
              {skill.name}
            </h2>
            <div className="flex items-center justify-center gap-2.5 mb-6 opacity-80">
              <Badge
                variant="secondary"
                className="font-mono text-[11px] font-medium px-3 py-0.5 rounded-full bg-muted hover:bg-muted border-0 shadow-none text-foreground/70 transition-colors"
              >
                v{skill.version}
              </Badge>
              <Badge
                variant="secondary"
                className="font-mono text-[11px] font-medium px-3 py-0.5 rounded-full bg-muted hover:bg-muted border-0 shadow-none text-foreground/70 transition-colors"
              >
                {skill.isCore
                  ? '核心系统'
                  : skill.isBundled
                    ? '内置'
                    : '用户安装'}
              </Badge>
            </div>

            {skill.description && (
              <p className="text-[14px] text-foreground/70 font-medium leading-[1.6] text-center px-4">
                {skill.description}
              </p>
            )}
          </div>

          <div className="space-y-7 px-1">
            {/* 来源区块 */}
            <div className="space-y-2">
              <h3 className="text-[13px] font-bold text-foreground/80">来源</h3>
              <div className="flex items-center gap-2 flex-wrap">
                <Badge
                  variant="secondary"
                  className="font-mono text-[11px] font-medium px-3 py-0.5 rounded-full bg-muted border-0 shadow-none text-foreground/70"
                >
                  {resolveSkillSourceLabel(skill)}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={skill.baseDir || '路径不可用'}
                  readOnly
                  className="h-[38px] font-mono text-[12px] bg-muted border-border rounded-xl text-foreground/70"
                />
                <Button
                  variant="outline"
                  size="icon"
                  className="h-[38px] w-[38px] border-border"
                  disabled={!skill.baseDir}
                  onClick={handleCopyPath}
                  title="复制路径"
                >
                  <CopyOutlined style={{ fontSize: 14 }} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-[38px] w-[38px] border-border"
                  disabled={!skill.baseDir}
                  onClick={() => onOpenFolder?.(skill)}
                  title="打开文件夹"
                >
                  <FolderOpenOutlined style={{ fontSize: 14 }} />
                </Button>
              </div>
            </div>

            {/* 技能文件预览 */}
            <SkillFilesPreview skill={skill} onOpenFolder={onOpenFolder} />

            {/* API 密钥区块 */}
            {!skill.isCore && (
              <div className="space-y-2">
                <h3 className="text-[13px] font-bold flex items-center gap-2 text-foreground/80">
                  <KeyOutlined
                    style={{ fontSize: 14 }}
                    className="text-primary"
                  />
                  API 密钥
                </h3>
                <Input
                  placeholder="输入 API 密钥（可选）"
                  value={apiKey}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setApiKey(e.target.value)
                  }
                  type="password"
                  className="h-[44px] font-mono text-[13px] bg-muted border-border rounded-xl focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40"
                />
                <p className="text-[12px] text-foreground/50 mt-2 font-medium">
                  此技能的主要 API 密钥。如果不需要或已在其他地方配置，请留空。
                </p>
              </div>
            )}

            {/* 环境变量区块 */}
            {!skill.isCore && (
              <div className="space-y-3">
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] font-bold text-foreground/80">
                      环境变量
                      {envVars.length > 0 && (
                        <Badge
                          variant="secondary"
                          className="ml-2 px-1.5 py-0 text-[10px] h-5 bg-muted text-foreground"
                        >
                          {envVars.length}
                        </Badge>
                      )}
                    </h3>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-[12px] font-semibold text-foreground/80 gap-1.5 px-2.5 hover:bg-muted"
                    onClick={handleAddEnv}
                  >
                    <PlusOutlined style={{ fontSize: 12 }} className="mr-1.5" />
                    添加变量
                  </Button>
                </div>

                <div className="space-y-2">
                  {envVars.length === 0 && (
                    <div className="text-[13px] text-foreground/50 font-medium italic flex items-center bg-muted border border-border rounded-xl px-4 py-3 shadow-sm">
                      未配置环境变量
                    </div>
                  )}

                  {envVars.map((env, index) => (
                    <div className="flex items-center gap-3" key={index}>
                      <Input
                        value={env.key}
                        onChange={(e) =>
                          handleUpdateEnv(index, 'key', e.target.value)
                        }
                        className="flex-1 h-[40px] font-mono text-[13px] bg-muted border-border rounded-xl focus-visible:ring-2 focus-visible:ring-blue-500/50 shadow-sm text-foreground"
                        placeholder="键"
                      />
                      <Input
                        value={env.value}
                        onChange={(e) =>
                          handleUpdateEnv(index, 'value', e.target.value)
                        }
                        className="flex-1 h-[40px] font-mono text-[13px] bg-muted border-border rounded-xl focus-visible:ring-2 focus-visible:ring-blue-500/50 shadow-sm text-foreground"
                        placeholder="值"
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 text-destructive/70 hover:text-destructive hover:bg-destructive/10 shrink-0 rounded-xl transition-colors"
                        onClick={() => handleRemoveEnv(index)}
                      >
                        <DeleteOutlined style={{ fontSize: 16 }} />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 外部链接区块 */}
            {skill.slug && !skill.isBundled && !skill.isCore && (
              <div className="flex gap-2 justify-center pt-8">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-[28px] text-[11px] font-medium px-3 gap-1.5 rounded-full border-border bg-transparent hover:bg-muted shadow-none text-foreground/70"
                  onClick={handleOpenClawhub}
                >
                  <GlobalOutlined style={{ fontSize: 12 }} />
                  ClawHub
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-[28px] text-[11px] font-medium px-3 gap-1.5 rounded-full border-border bg-transparent hover:bg-muted shadow-none text-foreground/70"
                  onClick={handleOpenEditor}
                >
                  <FileTextOutlined style={{ fontSize: 12 }} />
                  查看手册
                </Button>
              </div>
            )}
          </div>

          {/* 底部操作按钮 */}
          <div className="pt-8 pb-4 flex items-center justify-center gap-4 w-full px-2 max-w-[340px] mx-auto">
            {!skill.isCore && (
              <Button
                onClick={handleSaveConfig}
                className={cn(
                  'flex-1 h-[42px] text-[13px] rounded-full font-semibold shadow-sm border border-transparent transition-all',
                  'bg-primary hover:bg-primary/90 text-primary-foreground',
                )}
                disabled={isSaving}
              >
                {isSaving ? '保存中...' : '保存配置'}
              </Button>
            )}

            {!skill.isCore && (
              <Button
                variant="outline"
                className="flex-1 h-[42px] text-[13px] rounded-full font-semibold shadow-sm bg-transparent border-border hover:bg-muted transition-colors text-foreground hover:text-foreground"
                onClick={() => {
                  if (!skill.isBundled && onUninstall && skill.slug) {
                    onUninstall(skill.slug);
                    onClose();
                  } else {
                    onToggle(!skill.enabled);
                  }
                }}
              >
                {!skill.isBundled && onUninstall
                  ? '卸载'
                  : skill.enabled
                    ? '禁用'
                    : '启用'}
              </Button>
            )}
          </div>
        </div>
      </Drawer>
  );
}
