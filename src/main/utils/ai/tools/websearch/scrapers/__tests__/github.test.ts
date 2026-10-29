/**
 * @jest-environment node
 */
// info GitHub 抓取器测试:URL 匹配 + 仓库信息与 README 解码

import { githubScraper, extractGithubRepoSlug } from '../github';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info 仓库 API fixture
const repoJson = JSON.stringify({
  full_name: 'facebook/react',
  description: 'The library for web and native user interfaces.',
  language: 'JavaScript',
  stargazers_count: 220000,
  forks_count: 45000,
  open_issues_count: 800,
  default_branch: 'main',
  homepage: 'https://react.dev',
  topics: ['react', 'frontend'],
  license: { spdx_id: 'MIT' },
});

// info README base64 fixture
const readmeJson = JSON.stringify({
  encoding: 'base64',
  content: Buffer.from('# React\n\nA declarative library.', 'utf-8').toString('base64'),
});

describe('github 抓取器', () => {
  it('命中 github.com 并解析仓库信息与 README', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://api.github.com/repos/facebook/react': jsonResponse(repoJson),
      'https://api.github.com/repos/facebook/react/readme': jsonResponse(readmeJson),
    });

    const result = await githubScraper.scrape('https://github.com/facebook/react', { fetchImpl });

    // info 断言关键字段
    expect(result.title).toBe('facebook/react');
    expect(result.content).toContain('The library for web');
    expect(result.content).toContain('A declarative library.');
    expect(result.content).toContain('MIT');
    expect(result.content).toContain('react, frontend');
  });

  it('README 获取失败时降级为仅仓库信息', async () => {
    // info README 路由 404
    const fetchImpl = createRoutedFetch({
      'https://api.github.com/repos/facebook/react': jsonResponse(repoJson),
      'https://api.github.com/repos/facebook/react/readme': errorResponse(404),
    });

    const result = await githubScraper.scrape('https://github.com/facebook/react', { fetchImpl });

    expect(result.title).toBe('facebook/react');
    expect(result.content).not.toContain('README');
  });

  it('slug 提取支持 .git 后缀并拒绝非法 URL', () => {
    expect(extractGithubRepoSlug('https://github.com/vuejs/core.git')).toEqual({
      owner: 'vuejs',
      repo: 'core',
    });
    expect(extractGithubRepoSlug('https://github.com/only-owner')).toBeNull();
    expect(extractGithubRepoSlug('https://example.com/a/b')).toBeNull();
  });

  it('仓库 API 失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://api.github.com/repos/a/b': errorResponse(500),
    });

    await expect(
      githubScraper.scrape('https://github.com/a/b', { fetchImpl }),
    ).rejects.toThrow();
  });
});
