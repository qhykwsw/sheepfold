import type { WechatAuthStatus } from '@sheepfold/domain';
import { checkWechatAuth } from '@sheepfold/sources/we-mp-rss';

const TTL_MS = 5 * 60_000;

const cache = globalThis as typeof globalThis & {
  sheepfoldWechatAuth?: { at: number; status: Promise<WechatAuthStatus> };
};

export function getWechatAuthStatus(): Promise<WechatAuthStatus> {
  const now = Date.now();
  if (!cache.sheepfoldWechatAuth || now - cache.sheepfoldWechatAuth.at > TTL_MS) {
    cache.sheepfoldWechatAuth = {
      at: now,
      status: checkWechatAuth({
        baseUrl: process.env.WECHAT_RSS_BASE_URL,
        password: process.env.WEMP_ADMIN_PASSWORD,
      }),
    };
  }
  return cache.sheepfoldWechatAuth.status;
}
