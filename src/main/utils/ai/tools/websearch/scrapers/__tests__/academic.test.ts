/**
 * @jest-environment node
 */
// info PubMed/Semantic Scholar/bioRxiv/Crossref 抓取器测试

import { pubMedScraper, extractPubMedPmid } from '../pubmed';
import { semanticScholarScraper, extractSemanticScholarPaperId } from '../semantic-scholar';
import { biorxivScraper, parseBiorxivTarget } from '../biorxiv';
import { crossrefScraper, extractCrossrefDoi } from '../crossref';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info PubMed esummary fixture
const esummary = JSON.stringify({
  result: {
    '39592187': {
      title: 'A deep learning approach for protein structure prediction.',
      authors: [{ name: 'Zhang, Y' }, { name: 'Li, M' }],
      fulljournalname: 'Nature Methods',
      pubdate: '2024 Jan',
      volume: '21',
      issue: '1',
      pages: '10-20',
      elocationid: 'doi: 10.1038/s41592-024-0001',
    },
  },
});

// info Semantic Scholar paper fixture
const s2Paper = JSON.stringify({
  paperId: 'a'.repeat(40),
  title: 'Language Models are Few-Shot Learners',
  abstract: 'We show that scaling language models enables few-shot learning.',
  authors: [{ name: 'Tom Brown' }, { name: 'Ben Mann' }],
  year: 2020,
  citationCount: 15000,
  fieldsOfStudy: ['Computer Science'],
  tldr: { text: 'GPT-3 shows strong few-shot ability.' },
  externalIds: { DOI: '10.5555/123', ArXiv: '2005.14165' },
});

// info bioRxiv details fixture
const biorxivJson = JSON.stringify({
  collection: [
    {
      title: 'A preprint on gene editing',
      authors: 'Doe J, Roe A',
      abstract: 'We demonstrate a new gene editing method.',
      biorxiv_doi: '10.1101/2024.01.01.123456',
      date: '2024-01-02',
      category: 'genetics',
      server: 'biorxiv',
    },
  ],
});

// info Crossref works fixture
const crossrefJson = JSON.stringify({
  message: {
    title: ['Attention Is All You Need'],
    author: [{ given: 'Ashish', family: 'Vaswani' }],
    'container-title': ['Advances in Neural Information Processing Systems'],
    publisher: 'Curran Associates',
    published: { 'date-parts': [[2017, 6, 12]] },
    DOI: '10.5555/3295222',
    'is-referenced-by-count': 90000,
    abstract: '<jats:p>The dominant sequence models are based on RNNs.</jats:p>',
  },
});

describe('pubmed 抓取器', () => {
  it('命中 pubmed.ncbi.nlm.nih.gov 并解析 esummary', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=39592187&retmode=json':
        jsonResponse(esummary),
    });

    const result = await pubMedScraper.scrape(
      'https://pubmed.ncbi.nlm.nih.gov/39592187/',
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toContain('protein structure prediction');
    expect(result.content).toContain('Nature Methods');
    expect(result.content).toContain('Zhang, Y');
    expect(result.content).toContain('10.1038/s41592-024-0001');
  });

  it('PMID 提取覆盖两种域名形态', () => {
    expect(extractPubMedPmid('https://pubmed.ncbi.nlm.nih.gov/123/abc')).toBe('123');
    expect(extractPubMedPmid('https://ncbi.nlm.nih.gov/pubmed/456')).toBe('456');
    expect(extractPubMedPmid('https://ncbi.nlm.nih.gov/books/1')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=1&retmode=json':
        errorResponse(500),
    });

    await expect(
      pubMedScraper.scrape('https://pubmed.ncbi.nlm.nih.gov/1/', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('semantic-scholar 抓取器', () => {
  it('命中 semanticscholar.org 并解析论文元数据', async () => {
    // info 注入静态路由
    const paperId = 'a'.repeat(40);
    const fetchImpl = createRoutedFetch({
      [`https://api.semanticscholar.org/graph/v1/paper/${paperId}?`]: jsonResponse(s2Paper),
    });

    const result = await semanticScholarScraper.scrape(
      `https://www.semanticscholar.org/paper/Language-Models/${paperId}`,
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toBe('Language Models are Few-Shot Learners');
    expect(result.content).toContain('Tom Brown');
    expect(result.content).toContain('GPT-3');
    expect(result.content).toContain('2005.14165');
  });

  it('论文 ID 提取覆盖多种 URL 形态', () => {
    const id40 = 'b'.repeat(40);
    expect(extractSemanticScholarPaperId(`https://semanticscholar.org/paper/${id40}`)).toBe(id40);
    expect(
      extractSemanticScholarPaperId(`https://api.semanticscholar.org/graph/v1/paper/URL:${id40}`),
    ).toBe(`URL:${id40}`);
    expect(extractSemanticScholarPaperId('https://semanticscholar.org/search?q=x')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      [`https://api.semanticscholar.org/graph/v1/paper/${'c'.repeat(40)}?`]: errorResponse(500),
    });

    await expect(
      semanticScholarScraper.scrape(
        `https://semanticscholar.org/paper/${'c'.repeat(40)}`,
        { fetchImpl },
      ),
    ).rejects.toThrow();
  });
});

describe('biorxiv 抓取器', () => {
  it('命中 biorxiv.org 并解析预印本详情', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://api.biorxiv.org/details/biorxiv/10.1101/2024.01.01.123456/na/json':
        jsonResponse(biorxivJson),
    });

    const result = await biorxivScraper.scrape(
      'https://www.biorxiv.org/content/10.1101/2024.01.01.123456v1',
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toBe('A preprint on gene editing');
    expect(result.content).toContain('Doe J, Roe A');
    expect(result.content).toContain('gene editing method');
  });

  it('定位解析覆盖 medrxiv 与非法路径', () => {
    expect(
      parseBiorxivTarget('https://www.medrxiv.org/content/10.1101/2024.02.02.222.full'),
    ).toEqual({ doi: '10.1101/2024.02.02.222', server: 'medrxiv' });
    expect(parseBiorxivTarget('https://biorxiv.org/search/x')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://api.biorxiv.org/details/biorxiv/10.1101/2024.01.01.1/na/json': errorResponse(500),
    });

    await expect(
      biorxivScraper.scrape('https://biorxiv.org/content/10.1101/2024.01.01.1', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('crossref 抓取器', () => {
  it('命中 doi.org 并解析 DOI 元数据', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://api.crossref.org/works/10.5555%2F3295222': jsonResponse(crossrefJson),
    });

    const result = await crossrefScraper.scrape('https://doi.org/10.5555/3295222', { fetchImpl });

    // info 断言关键字段
    expect(result.title).toBe('Attention Is All You Need');
    expect(result.content).toContain('Ashish Vaswani');
    expect(result.content).toContain('Advances in Neural Information Processing Systems');
    expect(result.content).toContain('2017-06-12');
    expect(result.content).toContain('dominant sequence models');
  });

  it('DOI 提取拒绝非法域名与空路径', () => {
    expect(extractCrossrefDoi('https://dx.doi.org/10.1000/x')).toBe('10.1000/x');
    expect(extractCrossrefDoi('https://doi.org/')).toBeNull();
    expect(extractCrossrefDoi('https://example.com/10.1000/x')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 404 响应
    const fetchImpl = createRoutedFetch({
      'https://api.crossref.org/works/10.9%2Fnone': errorResponse(404),
    });

    await expect(
      crossrefScraper.scrape('https://doi.org/10.9/none', { fetchImpl }),
    ).rejects.toThrow();
  });
});
