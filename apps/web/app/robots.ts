import type { MetadataRoute } from 'next';

const AI_CRAWLERS = [
  'GPTBot',
  'ClaudeBot',
  'anthropic-ai',
  'CCBot',
  'Google-Extended',
  'Applebot-Extended',
  'Bytespider',
  'Amazonbot',
  'meta-externalagent',
  'cohere-ai',
];

// 条目页是别人文章的全文和译文，搜索页的地址没有尽头，都不让抓
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/items/', '/search'] },
      { userAgent: AI_CRAWLERS, disallow: '/' },
    ],
  };
}
