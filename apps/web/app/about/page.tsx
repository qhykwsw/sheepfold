import { IMPORTANT_THRESHOLD } from '@sheepfold/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Eyebrow } from '@/components/eyebrow';
import { SectionHeading } from '@/components/section-heading';
import { activeDomains } from '@/lib/domains';
import { fullText } from '@/lib/flags';
import { cadenceOf, SCHEDULES } from '@sheepfold/queue/schedules';

export const metadata: Metadata = {
  title: '关于',
  description: '电子羊圈是什么、怎么读、数据从哪里来，以及怎样用 MCP 和 REST 接口取数据',
};
export const dynamic = 'force-dynamic';

const REPO = 'https://github.com/qhykwsw/sheepfold';

const link =
  'underline decoration-brand-deep decoration-2 underline-offset-4 transition-colors hover:bg-brand';

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={link}>
      {children}
    </a>
  );
}

function Terms({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="frame mt-4 px-5 [&>*+*]:rule-dots">
      {rows.map(([term, meaning]) => (
        <div key={term} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4 py-3">
          <dt className="font-bold">{term}</dt>
          <dd className="leading-[1.8] text-muted-foreground">{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AboutPage() {
  const domains = await activeDomains();
  return (
    <article className="mx-auto flex w-full max-w-[46rem] flex-col gap-10 text-[0.9375rem]">
      <header>
        <Eyebrow>关于</Eyebrow>
        <h1 className="mt-3 text-[2rem] leading-[1.2] font-black md:text-[2.625rem]">
          电子羊圈是什么
        </h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.85] font-medium text-pretty md:text-lg">
          一个人用的资讯雷达：从配置好的信源汇聚自己关注的各个领域的一手信息和讨论度，
          {domains.length > 0 ? `现在关注的领域是${domains.map((d) => d.name).join('、')}。` : ''}
          选什么、排在哪里全是自动的，没有人工编辑：信源有级别，模型给每个条目打重要度，
          再看有多少信源在说同一件事。
        </p>
      </header>

      <section>
        <SectionHeading title="怎么读" />
        <Terms
          rows={[
            [
              '每日简报',
              <>
                <Link href="/" className={link}>
                  首页
                </Link>
                。汇总一天里最重要的事件，按领域分节，每节的第一条是头条，每条附一句点评；
                {cadenceOf(SCHEDULES.briefPartial.cron)}出一版，第二天早上出终版。
              </>,
            ],
            [
              '快讯',
              <>
                <Link href="/feed" className={link}>
                  按时间排列的条目流
                </Link>
                ，非中文的已译成中文。再来时会标出上次读到的位置。
              </>,
            ],
            [
              '热点',
              <>
                <Link href="/hot" className={link}>
                  最近 48 小时
                </Link>
                仍有新条目、被至少两个信源提到的事件，按讨论度排序，每个领域都留有位置。
              </>,
            ],
            [
              '趋势',
              <>
                <Link href="/trends" className={link}>
                  长期话题
                </Link>
                每天的讨论度。每周为讨论度最高的几个话题各写一篇趋势解读。
              </>,
            ],
            [
              '专栏',
              <>
                <Link href="/columns" className={link}>
                  持续更新的结构化数据
                </Link>
                ：模型排行、AI
                比赛、开源项目、财报、配件行情、喜加一、版号、独立游戏、大厂游戏、小游戏、手游收入榜。
              </>,
            ],
          ]}
        />
        <p className="mt-4 leading-[1.8] text-muted-foreground">
          在任何页面按 <kbd className="rounded-xs border px-1.5 py-0.5 font-mono text-xs">/</kbd>{' '}
          都能唤出搜索。
        </p>
      </section>

      <section>
        <SectionHeading title="几个词" />
        <Terms
          rows={[
            ['条目', '某个信源的一次发布，如一篇博客、一条公告、一条帖子，是这里收录的最小单位。'],
            ['事件', '某个当事方在某个时间点做的一件事，聚合所有报道它的条目。'],
            ['首报', '收录的条目里，关于某个事件最早出现的那条，不论发布者是谁。'],
            ['官方发布', '由事件的当事方或数据的所有方直接发布的条目。'],
            [
              '讨论度',
              '有多少信源在说这件事：每个信源按类型计权，同一个信源只算一次，随时间衰减。条形的满格是同一领域现在最热的那件事。',
            ],
            [
              '重要',
              `模型按领域的标准给出 0–100 的重要度，达到 ${IMPORTANT_THRESHOLD} 就标为重要。`,
            ],
          ]}
        />
      </section>

      <section>
        <SectionHeading title="数据从哪里来" />
        <div className="flex flex-col gap-3 pt-4 leading-[1.8] text-muted-foreground">
          <p>
            每个条目都链接回它的原文。
            {fullText
              ? '正文和译文是为了自己阅读方便保存的，版权归原作者和原发布方所有。'
              : '这个站点不展示正文，只给标题、摘要和原文链接。'}
            摘要、译文、点评、上榜原因和趋势解读由模型生成，可能有错，以原文为准。
          </p>
          <p>
            模型排行的对战排名来自 LMArena 在 Hugging Face 公开的{' '}
            <Out href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset">
              leaderboard-dataset
            </Out>
            ；智能指数、价格、速度和媒体榜单来自{' '}
            <Out href="https://artificialanalysis.ai/">Artificial Analysis</Out>。
          </p>
          <p>
            独立游戏的在线人数和关注数来自 Steam 的公开接口，本站与 Valve
            无关，也没有得到它的认可；视频播放按游戏名在 B 站搜索统计。喜加一来自 Epic 游戏商城和
            GamerPower。版号取自国家新闻出版署的审批公示，财报日期取自巨潮资讯和 Nasdaq。
          </p>
          <p>
            配件行情的价格取自京东自营的商品页，是采集用的账号、收货地设在上海时看到的到手价，
            只作行情参考。
          </p>
        </div>
      </section>

      <section>
        <SectionHeading title="开源和接口" />
        <div className="flex flex-col gap-3 pt-4 leading-[1.8] text-muted-foreground">
          <p>
            代码在 <Out href={REPO}>GitHub</Out>
            上开源。领域、关注对象和信源都是配置，换成自己关心的领域就能跑一个自己的。
          </p>
          <p>
            除了网页，还有匿名只读的 REST 接口（<code className="font-mono text-sm">/api/*</code>
            ）和 MCP 服务（<code className="font-mono text-sm">POST /mcp</code>
            ，Streamable HTTP），能力和上面的板块一一对应，写东西时可以让模型直接查。在支持 MCP
            的客户端里添加一个远程服务，地址填接口所在的域名加{' '}
            <code className="font-mono text-sm">/mcp</code>，不需要密钥；按 IP 限流。
          </p>
        </div>
      </section>
    </article>
  );
}
