import {
  getPcPartPlatformStatuses,
  getWechatSourceStats,
  getXTimelineSource,
  type Database,
  type PcPartPlatformStatus,
} from '@sheepfold/db';
import {
  PC_PART_BLOCK_PAUSE_HOURS,
  PC_PART_REPEAT_BLOCK_HOURS,
  type PcPartPlatform,
  type WechatAuthStatus,
} from '@sheepfold/domain';
import type { Tone } from './tone';
import { getWechatAuthStatus } from './wechat-auth';

type LoginKey = 'wechat' | 'x' | PcPartPlatform;

export interface LoginStatus {
  key: LoginKey;
  label: string;
  tone: Tone;
  word: string;
  text: string;
  lastOk: Date | null;
}

const LOGIN_LABELS: Record<LoginKey, string> = {
  wechat: '微信读书',
  x: 'X 采集账号',
  jd: '京东',
};

export const weMpRssUrl = () => process.env.WECHAT_RSS_PUBLIC_URL || 'http://127.0.0.1:8001';

function wechatStatus(
  auth: WechatAuthStatus,
  stats: Awaited<ReturnType<typeof getWechatSourceStats>>,
): LoginStatus {
  const base = { key: 'wechat' as const, label: LOGIN_LABELS.wechat, lastOk: stats.latestItemAt };
  switch (auth.state) {
    case 'ok':
      return { ...base, tone: 'ok', word: '正常', text: '凭证有效，公众号照常更新' };
    case 'expired':
      return { ...base, tone: 'bad', word: '登录态失效', text: auth.message };
    case 'unreachable':
      return { ...base, tone: 'warn', word: '查不到', text: auth.message };
    case 'unconfigured':
      return {
        ...base,
        tone: 'unknown',
        word: '查不到',
        text: '没有配置 we-mp-rss 的地址和密码，查不到登录状态',
      };
  }
}

function xStatus(source: Awaited<ReturnType<typeof getXTimelineSource>>): LoginStatus {
  const base = {
    key: 'x' as const,
    label: LOGIN_LABELS.x,
    lastOk: source?.lastSucceededAt ?? null,
  };
  if (!source)
    return { ...base, tone: 'unknown', word: '查不到', text: '没有在采的关注时间线信源' };
  if (source.health === 'broken')
    return {
      ...base,
      tone: 'bad',
      word: '登录态失效',
      text: `关注时间线连续失败 ${source.consecutiveFailures} 次，采集账号的 Cookie 多半失效了`,
    };
  if (source.health === 'failing')
    return {
      ...base,
      tone: 'warn',
      word: '失败中',
      text: `关注时间线连续失败 ${source.consecutiveFailures} 次，还没到失效`,
    };
  if (source.health === 'pending')
    return { ...base, tone: 'unknown', word: '待抓取', text: '关注时间线还没抓过' };
  return { ...base, tone: 'ok', word: '正常', text: '关注时间线照常抓取' };
}

export function pcPartLogin(status: PcPartPlatformStatus): LoginStatus {
  const base = {
    key: status.platform,
    label: LOGIN_LABELS[status.platform],
    lastOk: status.lastSuccessAt,
  };
  const reason = status.message ? `：${status.message}` : '';
  if (!status.seen)
    return {
      ...base,
      tone: 'bad',
      word: '未登录',
      text: '还没在这个平台开过商品页，采集账号多半没登录过',
    };
  if (status.state === 'login_required')
    return {
      ...base,
      tone: 'bad',
      word: '登录态失效',
      text: `登录态失效${reason}，配件行情暂停采集`,
    };
  if (status.state === 'paused')
    return {
      ...base,
      tone: 'bad',
      word: '暂停',
      text: `${PC_PART_REPEAT_BLOCK_HOURS} 小时内被拦了两次或账号被警告，配件行情暂停采集${reason}`,
    };
  if (status.state === 'blocked')
    return {
      ...base,
      tone: 'warn',
      word: '被拦',
      text: `遇到验证或频控，停 ${PC_PART_BLOCK_PAUSE_HOURS} 小时后的场次再试${reason}`,
    };
  if (status.sessionUntil)
    return { ...base, tone: 'ok', word: '采集中', text: '正在一款接一款地看商品' };
  if (!status.attemptedAt)
    return { ...base, tone: 'unknown', word: '等待采集', text: '已恢复采集，下一场开始开商品页' };
  if (!status.lastSuccessAt)
    return {
      ...base,
      tone: 'warn',
      word: '没读到价格',
      text: `开过商品页但还没读到过价格，连续 ${status.failures} 次`,
    };
  return {
    ...base,
    tone: 'ok',
    word: '正常',
    text: `登录态有效，今天开了 ${status.pagesToday} 个商品页`,
  };
}

export interface Logins {
  statuses: LoginStatus[];
  pcParts: PcPartPlatformStatus[];
  wechat: Awaited<ReturnType<typeof getWechatSourceStats>>;
  x: Awaited<ReturnType<typeof getXTimelineSource>>;
}

export async function loadLogins(db: Database, now: Date): Promise<Logins> {
  const [auth, wechat, x, pcParts] = await Promise.all([
    getWechatAuthStatus(),
    getWechatSourceStats(db),
    getXTimelineSource(db),
    getPcPartPlatformStatuses(db, now),
  ]);
  return {
    statuses: [wechatStatus(auth, wechat), xStatus(x), ...pcParts.map(pcPartLogin)],
    pcParts,
    wechat,
    x,
  };
}
