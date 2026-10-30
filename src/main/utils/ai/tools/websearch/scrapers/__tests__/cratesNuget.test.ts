/**
 * @jest-environment node
 */
// info crates.io/NuGet 抓取器测试:URL 匹配 + 包元数据解析

import { cratesIoScraper, extractCratesIoName } from '../crates-io';
import { nugetScraper, parseNugetTarget } from '../nuget';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info crates.io API fixture
const cratesJson = JSON.stringify({
  crate: {
    name: 'serde',
    description: 'Serialization framework for Rust',
    downloads: 300000000,
    recent_downloads: 5000000,
    max_version: '1.0.210',
    repository: 'https://github.com/serde-rs/serde',
    homepage: null,
    documentation: 'https://docs.rs/serde',
    keywords: ['serde', 'serialization'],
    categories: ['encoding'],
  },
  versions: [
    { num: '1.0.210', license: 'MIT OR Apache-2.0', created_at: '2024-08-01T00:00:00Z', downloads: 1000 },
  ],
});

// info NuGet flatcontainer fixture
const nugetVersions = JSON.stringify({ versions: ['1.0.0', '1.1.0', '2.0.0'] });
// info nuspec fixture
const nugetNuspec = JSON.stringify({
  metadata: {
    id: 'Newtonsoft.Json',
    version: '2.0.0',
    description: 'Popular JSON framework for .NET',
    authors: 'James Newton-King',
    projectUrl: 'https://www.newtonsoft.com/json',
    licenseUrl: 'https://licenses.nuget.org/MIT',
    tags: ['json'],
  },
});

describe('crates-io 抓取器', () => {
  it('命中 crates.io 并解析 crate 元数据', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://crates.io/api/v1/crates/serde': jsonResponse(cratesJson),
    });

    const result = await cratesIoScraper.scrape('https://crates.io/crates/serde', { fetchImpl });

    // info 断言关键字段
    expect(result.title).toBe('serde');
    expect(result.content).toContain('Serialization framework');
    expect(result.content).toContain('1.0.210');
    expect(result.content).toContain('MIT OR Apache-2.0');
    expect(result.content).toContain('serde, serialization');
  });

  it('crate 名提取支持带版本路径', () => {
    expect(extractCratesIoName('https://crates.io/crates/tokio/1.0.0')).toBe('tokio');
    expect(extractCratesIoName('https://example.com/crates/x')).toBeNull();
  });

  it('API 失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://crates.io/api/v1/crates/x': errorResponse(500),
    });

    await expect(
      cratesIoScraper.scrape('https://crates.io/crates/x', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('nuget 抓取器', () => {
  it('命中 nuget.org 并解析包元数据与版本列表', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://api.nuget.org/v3-flatcontainer/newtonsoft.json/index.json': jsonResponse(nugetVersions),
      'https://api.nuget.org/v3-flatcontainer/newtonsoft.json/2.0.0/nuget.json': jsonResponse(nugetNuspec),
    });

    const result = await nugetScraper.scrape(
      'https://www.nuget.org/packages/Newtonsoft.Json/2.0.0',
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toBe('Newtonsoft.Json');
    expect(result.content).toContain('Popular JSON framework');
    expect(result.content).toContain('James Newton-King');
    expect(result.content).toContain('1.1.0');
  });

  it('包定位解析支持带版本与拒绝非法域名', () => {
    expect(parseNugetTarget('https://nuget.org/packages/Xunit/1.2.3')).toEqual({
      packageName: 'Xunit',
      version: '1.2.3',
    });
    expect(parseNugetTarget('https://example.com/packages/x')).toBeNull();
  });

  it('版本接口失败时抛出错误', async () => {
    // info 注入 404 响应
    const fetchImpl = createRoutedFetch({
      'https://api.nuget.org/v3-flatcontainer/ghost/index.json': errorResponse(404),
    });

    await expect(
      nugetScraper.scrape('https://www.nuget.org/packages/ghost', { fetchImpl }),
    ).rejects.toThrow();
  });
});
