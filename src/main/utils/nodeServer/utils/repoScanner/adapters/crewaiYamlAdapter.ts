/**
 * CrewAI YAML适配器
 * 适配 CrewAI Agent 定义格式
 * 特征：.yaml/.yml文件，含role/goal/backstory字段
 * 复用gray-matter依赖的js-yaml，无需新增依赖
 */
import * as fs from 'fs';
import yaml from 'js-yaml';
import type { RepoAdapter, ScannedAgentFile, ParsedAgentDefinition } from '../types';
import { extractStr, extractStrArray } from './adapterUtils';

/* CrewAI YAML适配器 */
export const crewaiYamlAdapter: RepoAdapter = {
  name: 'crewai-yaml',
  priority: 2,

  /* 检测：存在.yaml/.yml文件，且内容含CrewAI特征字段role */
  detect: (files: ScannedAgentFile[]): boolean => {
    const yamlFiles = files.filter(
      (f) => f.relativePath.endsWith('.yaml') || f.relativePath.endsWith('.yml'),
    );
    if (yamlFiles.length === 0) {
      return false;
    }
    /* 采样前2个yaml文件，检查是否含CrewAI特征字段role */
    for (const f of yamlFiles.slice(0, 2)) {
      try {
        const content = fs.readFileSync(f.filePath, 'utf-8');
        const parsed = yaml.load(content, { schema: yaml.JSON_SCHEMA });
        if (parsed && typeof parsed === 'object') {
          const agentData = extractAgentData(parsed as Record<string, unknown>);
          if (agentData && typeof agentData.role === 'string') {
            return true;
          }
        }
      } catch {
        /* 忽略读取/解析失败 */
      }
    }
    return false;
  },

  /* 筛选：保留所有.yaml/.yml文件 */
  filterAgentFiles: (files: ScannedAgentFile[]): ScannedAgentFile[] => {
    return files.filter(
      (f) => f.relativePath.endsWith('.yaml') || f.relativePath.endsWith('.yml'),
    );
  },

  /* 解析：使用js-yaml解析YAML内容 */
  parse: (file: ScannedAgentFile, content: string): ParsedAgentDefinition | null => {
    try {
      /* 使用JSON_SCHEMA限制仅允许JSON兼容类型，防止!!js/function等危险标签 */
      const parsed = yaml.load(content, { schema: yaml.JSON_SCHEMA });
      if (!parsed || typeof parsed !== 'object') {
        return null;
      }

      /* 处理两种格式：
       * 1. 单个Agent: { role, goal, backstory, ... }
       * 2. 包裹格式: { agent: { role, goal, backstory, ... } } 或 { agents: [...] }
       */
      const agentData = extractAgentData(parsed as Record<string, unknown>);
      if (!agentData) {
        return null;
      }

      /* 校验必要字段 */
      const role = extractStr(agentData, 'role');
      const goal = extractStr(agentData, 'goal');
      const backstory = extractStr(agentData, 'backstory');

      /* 至少要有role字段才认为是有效的CrewAI Agent定义 */
      if (!role) {
        return null;
      }

      /* 名称优先级：name > role截断 > 文件名 */
      const name = extractStr(agentData, 'name') || role.slice(0, 20);

      return {
        sourcePath: file.relativePath,
        sourceFileName: file.fileName,
        name: name.trim(),
        description: extractStr(agentData, 'description') || goal || '',
        role: role.trim(),
        goal: goal || '完成分配的任务',
        backstory: backstory || `一位专业的${name.trim()}`,
        capabilities: extractStrArray(agentData, 'capabilities'),
        triggerKeywords: [],
        promptContent: backstory || role,
        category: file.parentDir,
        icon: null,
        frontmatter: agentData,
      };
    } catch {
      /* YAML解析失败，跳过此文件 */
      return null;
    }
  },
};

/**
 * 从YAML解析结果中提取Agent数据
 * 支持三种格式：直接对象、agent包裹、agents数组中的单个
 */
function extractAgentData(data: Record<string, unknown>): Record<string, unknown> | null {
  /* 格式1：直接是Agent对象（含role字段） */
  if (typeof data.role === 'string') {
    return data;
  }

  /* 格式2：{ agent: { role, goal, backstory } } */
  if (data.agent && typeof data.agent === 'object' && !Array.isArray(data.agent)) {
    const agentObj = data.agent as Record<string, unknown>;
    if (typeof agentObj.role === 'string') {
      return agentObj;
    }
  }

  /* 格式3：{ agents: [{ role, goal, backstory }, ...] } - 仅取第一个 */
  if (Array.isArray(data.agents) && data.agents.length > 0) {
    const firstAgent = data.agents[0];
    if (firstAgent && typeof firstAgent === 'object' && typeof firstAgent.role === 'string') {
      return firstAgent as Record<string, unknown>;
    }
  }

  return null;
}
