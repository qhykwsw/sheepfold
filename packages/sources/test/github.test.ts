import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseGithubNodes,
  parseGithubRestRepo,
  parseGithubSearch,
  parseGithubStarHistory,
  parseGithubTrending,
} from '../src/columns/github';
import { SourceFetchError } from '../src/errors';

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/github/${name}`, import.meta.url), 'utf8');

const kindOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof SourceFetchError ? error.kind : 'other';
  }
  return null;
};

describe('GitHub Trending', () => {
  it('日榜：取 owner/repo 和今天新增的星数，千分位去掉', () => {
    expect(parseGithubTrending(fixture('trending-daily.html'))).toEqual([
      { fullName: 'elementalsouls/Claude-BugHunter', starsInPeriod: 1597 },
      { fullName: 'obra/superpowers', starsInPeriod: 854 },
      { fullName: 'HKUDS/CLI-Anything', starsInPeriod: 746 },
    ]);
  });

  it('周榜写的是 stars this week', () => {
    expect(parseGithubTrending(fixture('trending-weekly.html'))).toEqual([
      { fullName: 'backnotprop/plannotator', starsInPeriod: 1631 },
      { fullName: 'google-labs-code/stitch-skills', starsInPeriod: 2619 },
    ]);
  });

  it('没写新增星数的行记为 null', () => {
    const html = fixture('trending-daily.html').replace(/[\d,]+ stars today/, '');
    expect(parseGithubTrending(html)[0]).toEqual({
      fullName: 'elementalsouls/Claude-BugHunter',
      starsInPeriod: null,
    });
  });

  it('冷门语言的空榜单返回空列表，页面改版了才报错', () => {
    expect(parseGithubTrending(fixture('trending-empty.html'))).toEqual([]);
    expect(kindOf(() => parseGithubTrending('<html><body><main></main></body></html>'))).toBe(
      'invalid',
    );
  });
});

describe('GitHub REST', () => {
  it('搜索结果转成 GithubRepo：主页的空串当没有，时间转成 Date', () => {
    const { total, repos } = parseGithubSearch(fixture('search.json'));
    expect(total).toBe(1257);
    expect(repos.map((repo) => repo.fullName)).toEqual([
      'affaan-m/ECC',
      'harry0703/MoneyPrinterTurbo',
      'mlabonne/llm-course',
      'esengine/DeepSeek-Reasonix',
    ]);
    expect(repos[0]).toEqual({
      githubId: 'R_kgDOQ77-1A',
      fullName: 'affaan-m/ECC',
      description:
        'The agent harness performance optimization system. Skills, instincts, memory, security, and research-first development for Claude Code, Codex, Opencode, Cursor and beyond.',
      homepage: 'https://ecc.tools',
      language: 'JavaScript',
      topics: [
        'ai-agents',
        'anthropic',
        'claude',
        'claude-code',
        'developer-tools',
        'llm',
        'mcp',
        'productivity',
      ],
      stars: 311368,
      createdAt: new Date('2026-01-18T00:51:51Z'),
      pushedAt: new Date('2026-11-23T04:55:48Z'),
      archived: false,
      fork: false,
    });
    expect(repos[1]!.homepage).toBeNull();
    expect(repos[2]!.language).toBeNull();
    expect(repos[3]!.archived).toBe(true);
  });

  it('单个仓库', () => {
    expect(parseGithubRestRepo(fixture('repo.json'))).toMatchObject({
      githubId: 'R_kgDOMbt5gA',
      fullName: 'jingyaogong/minimind',
      homepage: 'https://jingyaogong.github.io/minimind',
      language: 'Python',
      topics: ['artificial-intelligence', 'large-language-model'],
      stars: 71761,
      createdAt: new Date('2024-07-27T04:34:12Z'),
    });
  });

  it('结构变了报 invalid', () => {
    const json = JSON.parse(fixture('repo.json')) as Record<string, unknown>;
    delete json.stargazers_count;
    expect(kindOf(() => parseGithubRestRepo(JSON.stringify(json)))).toBe('invalid');
    expect(kindOf(() => parseGithubSearch('<html>rate limited</html>'))).toBe('parse');
  });
});

describe('GitHub GraphQL', () => {
  it('nodes 转成和 REST 一样的 GithubRepo', () => {
    const fromGraphql = parseGithubNodes(fixture('nodes.json'));
    const fromRest = parseGithubSearch(fixture('search.json')).repos.slice(0, 3);
    expect(fromGraphql).toEqual(fromRest);
  });

  it('已删除的 id 是 null，带一条 NOT_FOUND，不算错', () => {
    expect(parseGithubNodes(fixture('nodes-missing.json')).map((repo) => repo.fullName)).toEqual([
      'affaan-m/ECC',
      'NousResearch/hermes-agent',
    ]);
  });

  it('别的错误照样抛出', () => {
    const forbidden = JSON.stringify({
      data: { nodes: [null] },
      errors: [
        {
          type: 'FORBIDDEN',
          path: ['nodes', 0],
          message: 'Resource not accessible by personal access token',
        },
      ],
    });
    expect(kindOf(() => parseGithubNodes(forbidden))).toBe('http');
  });
});

describe('GitHub 加星历史', () => {
  const since = new Date('2026-11-20T03:26:00Z');

  it('按天累加 since 之后的加星数，到了 since 所在的那一周就不用再翻', () => {
    expect(parseGithubStarHistory(fixture('star-history.json'), since)).toEqual({
      count: 85,
      done: true,
    });
  });

  it('从头算等于总星数；不满 30 周说明没有更早的了', () => {
    expect(parseGithubStarHistory(fixture('star-history.json'), new Date(0))).toEqual({
      count: 5103,
      done: true,
    });
  });

  it('满 30 周还没到 since，要接着翻下一页', () => {
    const weeks = Array.from({ length: 30 }, (_, i) => ({
      week: 1795305600 - i * 7 * 86400,
      total: 7,
      days: [1, 1, 1, 1, 1, 1, 1],
    }));
    expect(parseGithubStarHistory(JSON.stringify(weeks), new Date(0))).toEqual({
      count: 210,
      done: false,
    });
  });
});
