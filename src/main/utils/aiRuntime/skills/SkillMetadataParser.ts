// info SKILL.md 元数据解析器

import * as fs from 'node:fs';

import { parseMarkdownFrontmatter } from '../ide/chat/markdownFrontmatterCore';
import { resolveSkillDescription } from '../ide/chat/skillDescriptionCore';

export interface SkillMetadata {
  name: string;
  description: string;
  author?: string;
  version?: string;
  tags: string[];
  systemPromptFragment: string;
}

export function parseSkillMdFile(filePath: string): SkillMetadata | null {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath, 'utf-8');
  return parseSkillContent(content);
}

export function parseSkillContent(content: string): SkillMetadata | null {
  const { meta, body } = parseMarkdownFrontmatter(content);
  const tags = (meta.tags ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);

  return {
    name: meta.name ?? 'unknown',
    description: resolveSkillDescription({ description: meta.description, body }),
    author: meta.author,
    version: meta.version,
    tags,
    systemPromptFragment: body.trim(),
  };
}
