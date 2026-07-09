// info SKILL.md 元数据解析器

import * as fs from 'node:fs';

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
  const frontmatter = parseFrontmatter(content);
  const body = extractBody(content);

  return {
    name: frontmatter?.name ? String(frontmatter.name) : 'unknown',
    description: frontmatter?.description ? String(frontmatter.description) : '',
    author: frontmatter?.author ? String(frontmatter.author) : undefined,
    version: frontmatter?.version ? String(frontmatter.version) : undefined,
    tags: Array.isArray(frontmatter?.tags) ? (frontmatter.tags as string[]) : [],
    systemPromptFragment: body,
  };
}

function parseFrontmatter(content: string): Record<string, unknown> | null {
  if (!content.startsWith('---')) return null;
  const endIndex = content.indexOf('\n---', 3);
  if (endIndex === -1) return null;

  const yamlBlock = content.slice(4, endIndex);
  const result: Record<string, unknown> = {};

  for (const line of yamlBlock.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIndex = trimmed.indexOf(':');
    if (colonIndex === -1) continue;

    const key = trimmed.slice(0, colonIndex).trim();
    const value: string = trimmed.slice(colonIndex + 1).trim();

    if (value.startsWith('[') && value.endsWith(']')) {
      result[key] = value.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
    } else {
      result[key] = value.replace(/^["']|["']$/g, '');
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

function extractBody(content: string): string {
  if (!content.startsWith('---')) return content;
  const endIndex = content.indexOf('\n---', 3);
  if (endIndex === -1) return content;
  const nextLine = content.indexOf('\n', endIndex + 4);
  if (nextLine === -1) return '';
  return content.slice(nextLine + 1).trim();
}
