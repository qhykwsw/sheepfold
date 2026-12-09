import {
  addPcPartModel,
  addPcPartRequest,
  countPcPartPagesDue,
  countPcPartRequests,
  findPcPartClues,
  finishPcPartRequest,
  findPcPartListing,
  getPcPartModel,
  getPcPartPlatformStatuses,
  listPcPartListings,
  listPcPartModels,
  listPcPartModelsWithoutListing,
  listPcPartRequests,
  removePcPartListing,
  retirePcPartModel,
  setPcPartModelHidden,
  type Database,
  type PcPartPlatformStatus,
} from '@sheepfold/db';
import {
  decidePcPartBrowse,
  PC_PART_CATEGORIES,
  PC_PART_CATEGORY_LABELS,
  PC_PART_LISTINGS_PER_PLATFORM,
  PC_PART_MODEL_LIMIT,
  PC_PART_PENDING_REQUEST_LIMIT,
  PC_PART_PLATFORM_LABELS,
  PC_PART_PLATFORMS,
  PC_PART_TIER_LABELS,
  parsePcPartListingUrl,
  pcPartListingUrl,
  PcPartModelInput,
  type PcPartListingRef,
  type PcPartPlatform,
} from '@sheepfold/domain';
import { parseModelJson } from '@sheepfold/llm';
import { CommandError, record, time, type CommandDeps } from './commands';
import { PC_PART_SEARCH_LIMIT_PER_WEEK } from './limits';

const SEARCH_PLATFORM: PcPartPlatform = 'jd';
const BROWSE_PLATFORM: PcPartPlatform = 'jd';

type PcPartCommandDeps = CommandDeps;

function requireRef(url: string): PcPartListingRef {
  const ref = parsePcPartListingUrl(url);
  if (!ref) {
    throw new CommandError(
      '只认京东主站的商品链接（item.jd.com/<sku>.html）；京东国际（jd.hk）、天猫、淘宝都不收',
    );
  }
  return ref;
}

export async function partsList(deps: PcPartCommandDeps, all: boolean): Promise<string> {
  const models = await listPcPartModels(deps.db, { includeHidden: all });
  const active = models.filter((model) => model.status === 'active' && !model.hidden).length;
  if (models.length === 0) return `还没有型号（在采上限 ${PC_PART_MODEL_LIMIT} 个）。`;
  const lines = [`在采的型号 ${active} 个，上限 ${PC_PART_MODEL_LIMIT} 个。`];
  for (const category of PC_PART_CATEGORIES) {
    const group = models.filter((model) => model.category === category);
    if (group.length === 0) continue;
    lines.push('', `## ${PC_PART_CATEGORY_LABELS[category]}`);
    for (const model of group) {
      const flags = [
        model.status === 'retired' ? '已停采' : null,
        model.hidden ? '已隐藏' : null,
      ].filter(Boolean);
      lines.push(
        `#${model.id} ［${PC_PART_TIER_LABELS[model.tier]}］${model.name}${flags.length ? `（${flags.join('，')}）` : ''}` +
          ` ${PC_PART_PLATFORMS.map((platform) => `${PC_PART_PLATFORM_LABELS[platform]} ${model.listings[platform]} 款`).join(' / ')}，最近采到价格 ${model.lastPricedOn ?? '—'}` +
          `${model.releasedOn ? `，发布 ${model.releasedOn}` : ''}${model.aliases.length ? `，别名 ${model.aliases.join('、')}` : ''}`,
      );
    }
  }
  return lines.join('\n');
}

export async function partsShow(deps: PcPartCommandDeps, id: number): Promise<string> {
  const model = await getPcPartModel(deps.db, id);
  if (!model) throw new CommandError(`没有型号 #${id}`);
  const listings = await listPcPartListings(deps.db, id);
  return [
    `#${model.id} ${model.name}［${PC_PART_CATEGORY_LABELS[model.category]} · ${PC_PART_TIER_LABELS[model.tier]}］${model.status === 'retired' ? '已停采' : '在采'}${model.hidden ? '，已隐藏' : ''}`,
    model.note ? `备注：${model.note}` : null,
    listings.length ? '商品：' : '还没有商品。',
    ...listings.map(
      (listing) =>
        `  #${listing.id} ${PC_PART_PLATFORM_LABELS[listing.platform]}［${listing.status === 'active' ? '在跟' : `不跟了：${listing.removedReason ?? ''}`}］${listing.shop}｜${listing.title}\n    ${listing.url}`,
    ),
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export async function partsAdd(
  deps: PcPartCommandDeps,
  json: string,
  note: string,
): Promise<string> {
  const parsed = PcPartModelInput.safeParse(parseModelJson(json));
  if (!parsed.success) {
    throw new CommandError(
      `型号写得不对：\n${parsed.error.issues.map((issue) => `- ${issue.path.join('.') || '整体'}：${issue.message}`).join('\n')}`,
    );
  }
  const result = await addPcPartModel(deps.db, parsed.data, note);
  if (!result.ok) throw new CommandError(result.reason);
  await record(deps, 'parts.add', String(result.value.id), { ...parsed.data }, note);
  return `已收录型号 #${result.value.id}「${result.value.name}」，接着给它找一款京东自营的商品：web search 找到 item.jd.com 的链接就 parts track，找不到或拿不准就 parts search <关键词> --model ${result.value.id}`;
}

export async function partsRetire(
  deps: PcPartCommandDeps,
  id: number,
  note: string,
): Promise<string> {
  const model = await getPcPartModel(deps.db, id);
  if (!model) throw new CommandError(`没有型号 #${id}`);
  if (!(await retirePcPartModel(deps.db, id, note, deps.now()))) {
    throw new CommandError(`型号 #${id} 已经停采了`);
  }
  await record(deps, 'parts.retire', String(id), { name: model.name }, note);
  return `已停采 #${id}「${model.name}」，数据保留`;
}

export async function partsHide(
  deps: PcPartCommandDeps,
  id: number,
  note: string,
): Promise<string> {
  const model = await getPcPartModel(deps.db, id);
  if (!model) throw new CommandError(`没有型号 #${id}`);
  await setPcPartModelHidden(deps.db, id, true, note);
  await record(deps, 'parts.hide', String(id), { name: model.name }, note);
  return `已隐藏 #${id}「${model.name}」：不在前台显示、不再采，之后也不会再收录`;
}

export async function partsClues(deps: PcPartCommandDeps, days: number): Promise<string> {
  const rows = await findPcPartClues(
    deps.db,
    new Date(deps.now().getTime() - days * 86_400_000),
    60,
  );
  if (rows.length === 0) return `近 ${days} 天收进来的条目里没有提到电脑配件的`;
  return `近 ${days} 天提到电脑配件的条目 ${rows.length} 个（只是线索）：\n${rows
    .map(
      (row) =>
        `- ${row.title}（${row.sourceName} · ${row.at.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}）${row.summary ? `\n   ${row.summary.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`,
    )
    .join('\n')}`;
}

export async function partsUntrack(
  deps: PcPartCommandDeps,
  listingId: number,
  note: string,
): Promise<string> {
  if (!(await removePcPartListing(deps.db, listingId, note, deps.now()))) {
    throw new CommandError(`商品 #${listingId} 不存在或已经不跟了`);
  }
  await record(deps, 'parts.untrack', String(listingId), {}, note);
  return `商品 #${listingId} 不再跟，价格历史保留`;
}

async function requirePendingRoom(deps: PcPartCommandDeps, platform: PcPartPlatform) {
  const pending = await countPcPartRequests(deps.db, { platform, status: 'pending' });
  if (pending >= PC_PART_PENDING_REQUEST_LIMIT) {
    throw new CommandError(
      `${PC_PART_PLATFORM_LABELS[platform]}已经排着 ${pending} 个请求，上限 ${PC_PART_PENDING_REQUEST_LIMIT} 个，等下一场采集处理完再排`,
    );
  }
}

export async function partsSearch(
  deps: PcPartCommandDeps,
  keyword: string,
  modelId: number | null,
  note: string | null,
): Promise<string> {
  const platform = SEARCH_PLATFORM;
  const query = keyword.trim();
  if (!query) throw new CommandError('需要搜索词');
  if (modelId === null) {
    throw new CommandError(
      '站内搜索是给型号找商品：加 --model <型号 id>，场次里挑一款京东自营的核对后直接收下',
    );
  }
  const model = await getPcPartModel(deps.db, modelId);
  if (!model) throw new CommandError(`没有型号 #${modelId}`);
  if (model.hidden || model.status !== 'active') {
    throw new CommandError(
      `型号 #${modelId} ${model.hidden ? '已隐藏' : '已停采'}，不再给它找商品`,
    );
  }
  const current = (await listPcPartListings(deps.db, modelId)).filter(
    (listing) => listing.platform === platform && listing.status === 'active',
  );
  if (current.length >= PC_PART_LISTINGS_PER_PLATFORM) {
    throw new CommandError(
      `型号 #${modelId} 已经在跟商品 #${current[0]!.id}；要换就先 parts untrack`,
    );
  }
  const pendingForModel = (await listPcPartRequests(deps.db, { status: 'pending' })).find(
    (request) => request.modelId === modelId,
  );
  if (pendingForModel) {
    throw new CommandError(
      `型号 #${modelId} 已经排着请求 #${pendingForModel.id}（${pendingForModel.query}），等它的结果`,
    );
  }
  const used = await countPcPartRequests(deps.db, {
    platform,
    kind: 'search',
    since: new Date(deps.now().getTime() - 7 * 86_400_000),
  });
  if (used >= PC_PART_SEARCH_LIMIT_PER_WEEK) {
    throw new CommandError(
      `${PC_PART_PLATFORM_LABELS[platform]}站内搜索 7 天里已经排了 ${used} 次，上限 ${PC_PART_SEARCH_LIMIT_PER_WEEK} 次；先用 web search 找商品链接`,
    );
  }
  await requirePendingRoom(deps, platform);
  const added = await addPcPartRequest(deps.db, {
    platform,
    kind: 'search',
    query,
    modelId,
    note,
    agentRunId: deps.runId,
  });
  if (!added.ok) throw new CommandError(added.reason);
  await record(deps, 'parts.search', String(added.value.id), { keyword: query, modelId }, note);
  return `已排站内搜索 #${added.value.id}「${query}」，给 #${model.id}「${model.name}」找商品：下一场采集时搜，挑京东自营、标题对得上的点进去核对，对得上就收下，之后用 parts requests 看结果`;
}

export async function partsTrack(
  deps: PcPartCommandDeps,
  url: string,
  modelId: number,
  note: string,
): Promise<string> {
  const ref = requireRef(url);
  const model = await getPcPartModel(deps.db, modelId);
  if (!model) throw new CommandError(`没有型号 #${modelId}`);
  if (model.hidden || model.status !== 'active') {
    throw new CommandError(
      `型号 #${modelId} ${model.hidden ? '已隐藏' : '已停采'}，不再给它加商品`,
    );
  }
  const current = (await listPcPartListings(deps.db, modelId)).filter(
    (listing) => listing.platform === ref.platform && listing.status === 'active',
  );
  if (current.length >= PC_PART_LISTINGS_PER_PLATFORM) {
    throw new CommandError(
      `型号 #${modelId} 在${PC_PART_PLATFORM_LABELS[ref.platform]}已经在跟商品 #${current[0]!.id}（每个型号跟 ${PC_PART_LISTINGS_PER_PLATFORM} 款）；要换就先 parts untrack`,
    );
  }
  const existing = await findPcPartListing(deps.db, ref);
  if (existing?.status === 'active') {
    throw new CommandError(`已经在跟这款商品：#${existing.id}（型号 #${existing.modelId}）`);
  }
  const pendingForModel = (await listPcPartRequests(deps.db, { status: 'pending' })).find(
    (request) => request.modelId === modelId,
  );
  if (pendingForModel) {
    throw new CommandError(
      `型号 #${modelId} 已经排着请求 #${pendingForModel.id}（${pendingForModel.query}），等它的结果`,
    );
  }
  await requirePendingRoom(deps, ref.platform);
  const added = await addPcPartRequest(deps.db, {
    platform: ref.platform,
    kind: 'track',
    query: pcPartListingUrl(ref),
    modelId,
    note,
    agentRunId: deps.runId,
  });
  if (!added.ok) throw new CommandError(added.reason);
  await record(
    deps,
    'parts.track',
    String(added.value.id),
    { modelId, url: added.value.query },
    note,
  );
  return `已排收录请求 #${added.value.id}：下一场采集时开这个商品页，店铺是${PC_PART_PLATFORM_LABELS[ref.platform]}自营就收到 #${modelId}「${model.name}」下，之后用 parts requests 看结果`;
}

export async function partsCancel(
  deps: PcPartCommandDeps,
  requestId: number,
  note: string,
): Promise<string> {
  const request = (await listPcPartRequests(deps.db, { status: 'pending' })).find(
    (row) => row.id === requestId,
  );
  if (!request) throw new CommandError(`请求 #${requestId} 不在排着的请求里`);
  await finishPcPartRequest(deps.db, request.id, 'failed', `撤销：${note}`, deps.now());
  await record(deps, 'parts.cancel', String(request.id), { query: request.query }, note);
  return `已撤销请求 #${request.id}（${request.query}）`;
}

export async function partsRequests(deps: PcPartCommandDeps, days: number): Promise<string> {
  const rows = await listPcPartRequests(deps.db, {
    since: new Date(deps.now().getTime() - days * 86_400_000),
  });
  if (rows.length === 0) return `近 ${days} 天没有排过请求`;
  const statusText = { pending: '排着', done: '办完', failed: '没办成' } as const;
  return rows
    .map((row) =>
      [
        `#${row.id} ［${statusText[row.status]}］${row.kind === 'search' ? `站内搜索「${row.query}」` : `收录 ${row.query} → 型号 #${row.modelId ?? '—'}`}，排于 ${time(row.createdAt)}${row.doneAt ? `，办于 ${time(row.doneAt)}` : ''}`,
        row.result ? row.result.replace(/^/gm, '   ') : null,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');
}

export async function partsStatus(deps: PcPartCommandDeps): Promise<string> {
  const now = deps.now();
  const lines: string[] = [];
  for (const status of await getPcPartPlatformStatuses(deps.db, now)) {
    const platform = status.platform;
    const label = PC_PART_PLATFORM_LABELS[platform];
    const due = await countPcPartPagesDue(deps.db, platform, now);
    const pending = await countPcPartRequests(deps.db, { platform, status: 'pending' });
    const missing = await listPcPartModelsWithoutListing(deps.db, platform);
    const decision = decidePcPartBrowse({
      now,
      state: status.state,
      attemptedAt: status.attemptedAt,
      sessionStartedAt: status.sessionStartedAt,
      sessionUntil: status.sessionUntil,
      due,
      requests: pending,
      pagesToday: status.pagesToday,
    });
    const next = status.sessionUntil
      ? `正在采集，最晚到 ${time(status.sessionUntil)}`
      : decision.action === 'start'
        ? '马上开一场'
        : `现在不开：${decision.reason}${decision.nextAt ? `，下一场约 ${time(decision.nextAt)}` : ''}`;
    lines.push(
      `${label}：${status.state}${status.message ? `（${status.message}）` : ''}`,
      `  今天开了 ${status.pagesToday} 页，还有 ${due} 款商品没开；${next}`,
      `  排着的请求 ${pending} 个；缺商品的在采型号 ${missing.length} 个${missing.length ? `：${missing.map((model) => `#${model.id} ${model.name}`).join('、')}` : ''}`,
    );
  }
  return lines.join('\n');
}

export async function decideBrowse(
  db: Database,
  now: Date,
  manual?: { limit?: number },
): Promise<{ status: PcPartPlatformStatus; decision: ReturnType<typeof decidePcPartBrowse> }> {
  const status = (await getPcPartPlatformStatuses(db, now)).find(
    (s) => s.platform === BROWSE_PLATFORM,
  )!;
  const decision = decidePcPartBrowse({
    now,
    state: status.state,
    attemptedAt: status.attemptedAt,
    sessionStartedAt: status.sessionStartedAt,
    sessionUntil: status.sessionUntil,
    due: await countPcPartPagesDue(db, BROWSE_PLATFORM, now),
    requests: await countPcPartRequests(db, { platform: BROWSE_PLATFORM, status: 'pending' }),
    pagesToday: status.pagesToday,
    ...(manual ? { manual } : {}),
  });
  return { status, decision };
}

export async function pcPartsNeedAgent(db: Database, now: Date): Promise<string | null> {
  if (new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 0) return '周日照例维护型号';
  for (const status of await getPcPartPlatformStatuses(db, now)) {
    if (status.state === 'login_required') continue;
    const missing = await listPcPartModelsWithoutListing(db, status.platform);
    if (missing.length === 0) continue;
    if ((await countPcPartRequests(db, { platform: status.platform, status: 'pending' })) > 0)
      continue;
    return `${PC_PART_PLATFORM_LABELS[status.platform]}有 ${missing.length} 个型号缺商品`;
  }
  return null;
}
