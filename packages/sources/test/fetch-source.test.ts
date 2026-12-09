import type { SourceConfig } from '@sheepfold/domain';
import { describe, expect, it } from 'vitest';
import { createHostThrottle, fetchSource, SourceFetchError, type FetchContext } from '../src';

function contextServing(body: BodyInit, init: ResponseInit = {}): FetchContext {
  return {
    rsshubBaseUrl: 'http://rsshub.test',
    fetch: async (input) => {
      const response = new Response(body, init);
      Object.defineProperty(response, 'url', { value: String(input) });
      return response;
    },
  };
}

async function expectFetchError(promise: Promise<unknown>, kind: SourceFetchError['kind']) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SourceFetchError);
  expect((error as SourceFetchError).kind).toBe(kind);
}

const rss = (items: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>t</title><link>https://example.com</link><description>d</description>${items}</channel></rss>`;

describe('fetchSource', () => {
  it('RSS：guid 作为外部 ID，解析发布时间和正文', async () => {
    const body = rss(`<item>
      <title>GPT-6 发布</title>
      <link>https://openai.com/index/gpt-6</link>
      <guid isPermaLink="false">openai-gpt-6</guid>
      <description>摘要</description>
      <pubDate>Fri, 23 Oct 2026 17:00:00 GMT</pubDate>
    </item>`);
    const [item] = await fetchSource(
      { kind: 'rss', url: 'https://openai.com/news/rss.xml' },
      contextServing(body),
    );
    expect(item).toMatchObject({
      externalId: 'openai-gpt-6',
      url: 'https://openai.com/index/gpt-6',
      title: 'GPT-6 发布',
      summary: '摘要',
      publishedAt: new Date('2026-10-23T17:00:00Z'),
    });
  });

  it('Atom：取 alternate 链接，标题去掉 HTML', async () => {
    const body = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>f</id><title>t</title><updated>2026-10-20T18:00:18Z</updated>
      <entry><id>tag:github.com,2008:v7.1</id><title type="html">TypeScript &lt;b&gt;7.1&lt;/b&gt; Beta</title><updated>2026-10-20T18:00:18Z</updated>
      <link rel="alternate" type="text/html" href="https://github.com/microsoft/TypeScript/releases/tag/v7.1-beta"/></entry></feed>`;
    const [item] = await fetchSource(
      { kind: 'rss', url: 'https://github.com/microsoft/TypeScript/releases.atom' },
      contextServing(body),
    );
    expect(item?.url).toBe('https://github.com/microsoft/TypeScript/releases/tag/v7.1-beta');
    expect(item?.title).toBe('TypeScript 7.1 Beta');
  });

  it('响应头没有 charset 时按 XML 声明解码 GBK', async () => {
    const head = new TextEncoder().encode(
      '<?xml version="1.0" encoding="gbk"?><rss version="2.0"><channel><title>t</title><link>https://example.cn</link><description>d</description><item><title>',
    );
    const zhongwen = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]);
    const tail = new TextEncoder().encode(
      '</title><link>https://example.cn/1</link></item></channel></rss>',
    );
    const [item] = await fetchSource(
      { kind: 'rss', url: 'https://example.cn/rss' },
      contextServing(new Uint8Array([...head, ...zhongwen, ...tail]), {
        headers: { 'content-type': 'application/xml' },
      }),
    );
    expect(item?.title).toBe('中文');
  });

  it('RSSHub 路由拼接到自建实例地址', async () => {
    let requested = '';
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://127.0.0.1:1200',
      fetch: async (input) => {
        requested = String(input);
        return new Response(
          rss('<item><title>a</title><link>https://www.anthropic.com/news/a</link></item>'),
        );
      },
    };
    await fetchSource({ kind: 'rsshub', route: '/anthropic/news' }, ctx);
    expect(requested).toBe('http://127.0.0.1:1200/anthropic/news');
  });

  it('JSON：按路径取字段，支持前缀和 Unix 时间', async () => {
    const config: SourceConfig = {
      kind: 'json',
      url: 'https://api.bilibili.com/x/web-interface/popular',
      itemsPath: '$.data.list[*]',
      fields: {
        id: '$.bvid',
        title: '$.title',
        url: { path: '$.bvid', prefix: 'https://www.bilibili.com/video/' },
        publishedAt: { path: '$.pubdate', format: 'unix' },
        author: '$.owner.name',
      },
    };
    const body = JSON.stringify({
      data: {
        list: [{ bvid: 'BV1xx', title: '视频', pubdate: 1761400000, owner: { name: 'up' } }],
      },
    });
    const [item] = await fetchSource(config, contextServing(body));
    expect(item).toMatchObject({
      externalId: 'BV1xx',
      url: 'https://www.bilibili.com/video/BV1xx',
      author: 'up',
      publishedAt: new Date(1761400000 * 1000),
    });
  });

  it('HTML：相对链接补全为绝对地址', async () => {
    const body = `<ul><li class="row"><a href="/microsoft/vscode">microsoft / vscode</a><p>Editor</p></li></ul>`;
    const [item] = await fetchSource(
      {
        kind: 'html',
        url: 'https://github.com/trending',
        itemSelector: 'li.row',
        fields: {
          title: { selector: 'a' },
          url: { selector: 'a', attr: 'href' },
          summary: { selector: 'p' },
        },
      },
      contextServing(body),
    );
    expect(item).toMatchObject({
      url: 'https://github.com/microsoft/vscode',
      title: 'microsoft / vscode',
      summary: 'Editor',
    });
  });

  it('0 个条目视为失败，除非配置允许为空', async () => {
    const config: SourceConfig = { kind: 'rss', url: 'https://example.com/rss' };
    await expectFetchError(fetchSource(config, contextServing(rss(''))), 'empty');
    await expect(
      fetchSource({ ...config, allowEmpty: true }, contextServing(rss(''))),
    ).resolves.toEqual([]);
  });

  it('条目都缺少链接时报格式不符', async () => {
    const body = rss('<item><title>没有链接</title></item>');
    await expectFetchError(
      fetchSource({ kind: 'rss', url: 'https://example.com/rss' }, contextServing(body)),
      'invalid',
    );
  });

  it('HTTP 错误和无法解析的响应分别归类', async () => {
    const config: SourceConfig = { kind: 'rss', url: 'https://example.com/rss' };
    await expectFetchError(fetchSource(config, contextServing('', { status: 503 })), 'http');
    await expectFetchError(fetchSource(config, contextServing('<html>not a feed</html>')), 'parse');
  });
});

describe('createHostThrottle', () => {
  it('同一域名串行并保持间隔，不同域名互不阻塞', async () => {
    const throttle = createHostThrottle({ 'reddit.com': 200 });
    const started: Record<string, number[]> = {};
    const task = (url: string) =>
      throttle(url, async () => {
        (started[new URL(url).host] ??= []).push(Date.now());
      });
    const begin = Date.now();
    await Promise.all([
      task('https://www.reddit.com/r/a/.rss'),
      task('https://www.reddit.com/r/b/.rss'),
      task('https://openai.com/news/rss.xml'),
    ]);
    const [first, second] = started['www.reddit.com']!;
    expect(second! - first!).toBeGreaterThanOrEqual(190);
    expect(started['openai.com']![0]! - begin).toBeLessThan(100);
  });
});

describe('联系邮箱', () => {
  const sec: SourceConfig = {
    kind: 'rss',
    url: 'https://www.sec.gov/cgi-bin/browse-edgar?output=atom',
  };
  const feed = rss('<item><title>6-K</title><link>https://www.sec.gov/a</link></item>');

  it('只在请求 sec.gov 时写进 User-Agent', async () => {
    const agents: string[] = [];
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://rsshub.test',
      contactEmail: 'sheepfold@example.com',
      fetch: async (_input, init) => {
        agents.push(new Headers(init?.headers).get('user-agent') ?? '');
        return new Response(feed);
      },
    };
    await fetchSource(sec, ctx);
    await fetchSource({ kind: 'rss', url: 'https://openai.com/news/rss.xml' }, ctx);
    expect(agents[0]).toContain('sheepfold@example.com');
    expect(agents[1]).not.toContain('sheepfold@example.com');
  });

  it('信源配置里写的 User-Agent 盖不掉 sec.gov 要求的联系邮箱', async () => {
    let agent = '';
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://rsshub.test',
      contactEmail: 'sheepfold@example.com',
      fetch: async (_input, init) => {
        agent = new Headers(init?.headers).get('user-agent') ?? '';
        return Response.json({ hits: [{ form: '10-Q', adsh: '0001-26-1' }] });
      },
    };
    await fetchSource(
      {
        kind: 'json',
        url: 'https://efts.sec.gov/LATEST/search-index?ciks=1',
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; sheepfold/0.1)' },
        itemsPath: '$.hits[*]',
        fields: { title: '$.form', url: '$.adsh' },
      },
      ctx,
    );
    expect(agent).toContain('sheepfold@example.com');
  });

  it('没配置联系邮箱时不请求 sec.gov', async () => {
    let called = false;
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://rsshub.test',
      fetch: async () => {
        called = true;
        return new Response(feed);
      },
    };
    await expectFetchError(fetchSource(sec, ctx), 'unsupported');
    expect(called).toBe(false);
  });
});

describe('公众号', () => {
  it('按 feedId 拼出 we-mp-rss 的 RSS 地址', async () => {
    let requested = '';
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://rsshub.test',
      wechatRssBaseUrl: 'http://we-mp-rss:8001',
      fetch: async (input) => {
        requested = String(input);
        return new Response(
          rss('<item><title>文章</title><link>https://mp.weixin.qq.com/s/abc</link></item>'),
        );
      },
    };
    const [item] = await fetchSource({ kind: 'wechat', feedId: 'MP_WXS_123' }, ctx);
    expect(requested).toBe('http://we-mp-rss:8001/feed/MP_WXS_123.rss');
    expect(item?.url).toBe('https://mp.weixin.qq.com/s/abc');
  });

  it('把微信读书通道写错的 ~ 改回 _', async () => {
    const ctx: FetchContext = {
      rsshubBaseUrl: 'http://rsshub.test',
      wechatRssBaseUrl: 'http://we-mp-rss:8001',
      fetch: async () =>
        new Response(
          rss(
            '<item><title>文章</title><link>https://mp.weixin.qq.com/s/v3B~w</link><guid>https://mp.weixin.qq.com/s/v3B~w</guid></item>',
          ),
        ),
    };
    const [item] = await fetchSource({ kind: 'wechat', feedId: 'MP_WXS_123' }, ctx);
    expect(item).toMatchObject({
      url: 'https://mp.weixin.qq.com/s/v3B_w',
      externalId: 'https://mp.weixin.qq.com/s/v3B_w',
    });
  });
});
