// info Skills 安装器 API handler
// info 对接 SkillService 真实业务逻辑

import {
  getSkillManagerList,
  setSkillInheritOpenclaw,
  setSkillLocalEnabled,
} from '../../../aiRuntime/skills/SkillManagerService';
import { SkillService } from '../../../aiRuntime/skills/SkillService';
import type {
  SetInheritRequest,
  SetSkillEnabledRequest,
} from '../../../aiRuntime/skills/types';

// info 获取 Skills 列表
export async function skillManagerListHandler(): Promise<{ data: unknown }> {
  const result = await getSkillManagerList();
  return { data: result };
}

// info 设置继承开关
export async function skillManagerSetInheritHandler({
  requestBody,
}: {
  requestBody: { body: SetInheritRequest };
}): Promise<{ data: unknown }> {
  setSkillInheritOpenclaw(requestBody.body.inherit);
  return { data: { ok: true } };
}

// info 设置本地启用/禁用
export async function skillManagerSetSkillEnabledHandler({
  requestBody,
}: {
  requestBody: { body: SetSkillEnabledRequest };
}): Promise<{ data: unknown }> {
  setSkillLocalEnabled(requestBody.body.slug, requestBody.body.enabled);
  return { data: { ok: true } };
}

// info 安装技能
export async function skillManagerInstallHandler({
  requestBody,
}: {
  requestBody: {
    body: {
      source: string;
      identifier: string;
      folderName?: string;
      approveScripts?: boolean;
      expectedIntegrity?: string;
    };
  };
}): Promise<{ data: unknown }> {
  try {
    const result = await SkillService.install(requestBody.body as {
      source: 'clawhub' | 'claude-plugins' | 'skills.sh' | 'zip' | 'directory';
      identifier: string;
      folderName?: string;
      approveScripts?: boolean;
      expectedIntegrity?: string;
    });
    return { data: { success: true, skill: result } };
  } catch (error) {
    return { data: { success: false, error: error instanceof Error ? error.message : String(error) } };
  }
}

// info 卸载技能
export async function skillManagerUninstallHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string } };
}): Promise<{ data: unknown }> {
  try {
    await SkillService.uninstall(requestBody.body.skillId);
    return { data: { success: true } };
  } catch (error) {
    return { data: { success: false, error: error instanceof Error ? error.message : String(error) } };
  }
}

// info 列出技能文件
export async function skillManagerListFilesHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string } };
}): Promise<{ data: unknown }> {
  const files = await SkillService.listFiles(requestBody.body.skillId);
  return { data: { files } };
}

// info 读取技能文件
export async function skillManagerReadFileHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string; filename: string } };
}): Promise<{ data: unknown }> {
  const content = await SkillService.readFile(requestBody.body.skillId, requestBody.body.filename);
  return { data: { content } };
}

// info 检查更新
export async function skillManagerCheckUpdateHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string } };
}): Promise<{ data: unknown }> {
  const result = await SkillService.checkForUpdate(requestBody.body.skillId);
  return { data: result };
}

// info 切换技能启用状态
export async function skillManagerToggleHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string; agentId: string; enabled: boolean } };
}): Promise<{ data: unknown }> {
  const result = await SkillService.toggle(requestBody.body);
  return { data: { skill: result } };
}

// info 刷新内容哈希
export async function skillManagerRefreshHashHandler({
  requestBody,
}: {
  requestBody: { body: { skillId: string } };
}): Promise<{ data: unknown }> {
  const hash = await SkillService.refreshContentHash(requestBody.body.skillId);
  return { data: { contentHash: hash } };
}

// info 发现系统技能（扫描外部 CLI 工具的技能目录）
export async function skillManagerDiscoverSystemHandler(): Promise<{ data: unknown }> {
  const candidates = await SkillService.discoverSystem();
  return { data: { candidates } };
}

// info 导入系统技能到托管库
export async function skillManagerImportSystemHandler({
  requestBody,
}: {
  requestBody: { body: { directoryPath: string; approveScripts?: boolean } };
}): Promise<{ data: unknown }> {
  try {
    const result = await SkillService.importSystem({
      directoryPath: requestBody.body.directoryPath,
      approveScripts: requestBody.body.approveScripts === true,
    });
    return { data: { success: true, skill: result } };
  } catch (error) {
    return { data: { success: false, error: error instanceof Error ? error.message : String(error) } };
  }
}
