/**
 * @jest-environment node
 */
// info npm/PyPI 抓取器测试:URL 匹配 + JSON 解析

import { npmScraper, extractNpmPackageName } from '../npm';
import { pypiScraper, extractPypiPackageName } from '../pypi';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info npm registry latest fixture
const npmLatest = JSON.stringify({
  name: 'left-pad',
  version: '1.3.0',
  description: 'String left pad',
  license: 'MIT',
  homepage: 'https://github.com/left-pad',
  repository: { url: 'git+https://github.com/left-pad/left-pad.git' },
  keywords: ['pad', 'string'],
  readme: '# left-pad\n\n pads a string.',
});

// info PyPI JSON API fixture
const pypiJson = JSON.stringify({
  info: {
    name: 'requests',
    version: '2.31.0',
    summary: 'Python HTTP for Humans.',
    author: 'Kenneth Reitz',
    license: 'Apache 2.0',
    requires_python: '>=3.7',
    home_page: 'https://requests.readthedocs.io',
    keywords: 'http,client',
    project_urls: { Source: 'https://github.com/psf/requests' },
  },
});

describe('npm 抓取器', () => {
  it('命中 npmjs.com 并解析包元数据', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://registry.npmjs.org/left-pad/latest': jsonResponse(npmLatest),
    });

    const result = await npmScraper.scrape('https://www.npmjs.com/package/left-pad', { fetchImpl });

    // info 断言关键字段
    expect(result.title).toBe('left-pad');
    expect(result.content).toContain('1.3.0');
    expect(result.content).toContain('MIT');
    expect(result.content).toContain('pads a string');
    expect(result.content).toContain('https://github.com/left-pad');
  });

  it('支持 scoped 包名提取', () => {
    expect(extractNpmPackageName('https://www.npmjs.com/package/@babel/core')).toBe('@babel/core');
    expect(extractNpmPackageName('https://npmjs.com/package/react')).toBe('react');
    expect(extractNpmPackageName('https://example.com/package/react')).toBeNull();
  });

  it('registry 失败时抛出错误', async () => {
    // info 注入 404 响应
    const fetchImpl = createRoutedFetch({
      'https://registry.npmjs.org/nope/latest': errorResponse(404),
    });

    await expect(
      npmScraper.scrape('https://www.npmjs.com/package/nope', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('pypi 抓取器', () => {
  it('命中 pypi.org 并解析包元数据', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://pypi.org/pypi/requests/json': jsonResponse(pypiJson),
    });

    const result = await pypiScraper.scrape('https://pypi.org/project/requests/', { fetchImpl });

    // info 断言关键字段
    expect(result.title).toBe('requests');
    expect(result.content).toContain('2.31.0');
    expect(result.content).toContain('Python HTTP for Humans');
    expect(result.content).toContain('Kenneth Reitz');
    expect(result.content).toContain('https://github.com/psf/requests');
  });

  it('支持带版本的 URL 提取包名', () => {
    expect(extractPypiPackageName('https://pypi.org/project/django/4.2/')).toBe('django');
    expect(extractPypiPackageName('https://example.com/project/x')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://pypi.org/pypi/x/json': errorResponse(500),
    });

    await expect(
      pypiScraper.scrape('https://pypi.org/project/x/', { fetchImpl }),
    ).rejects.toThrow();
  });
});
