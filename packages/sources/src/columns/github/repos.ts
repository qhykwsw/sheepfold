import type { GithubRepo } from '@sheepfold/domain';
import { z } from 'zod';
import type { FetchContext } from '../../http';
import { readJson } from '../competitions/shared';
import { githubGraphql, githubRest, readGraphql, repoPath } from './client';

/** 搜索接口每页最多 100 条，一个查询最多翻到第 1000 条 */
const PER_PAGE = 100;
const SEARCH_LIMIT = 1000;
/** nodes 一次最多查 100 个 id */
const NODES_BATCH = 100;
/** 一个仓库最多 20 个 topic */
const TOPICS_LIMIT = 20;

const blankToNull = (value: string | null | undefined) => value?.trim() || null;

const RestRepo = z.object({
  node_id: z.string(),
  full_name: z.string(),
  description: z.string().nullable(),
  homepage: z.string().nullable(),
  language: z.string().nullable(),
  topics: z.array(z.string()).default([]),
  stargazers_count: z.number().int(),
  created_at: z.iso.datetime(),
  pushed_at: z.iso.datetime().nullable(),
  archived: z.boolean(),
  fork: z.boolean(),
  private: z.boolean(),
});
type RestRepo = z.infer<typeof RestRepo>;

const SearchResponse = z.object({
  total_count: z.number().int(),
  items: z.array(RestRepo),
});

function fromRest(repo: RestRepo): GithubRepo {
  return {
    githubId: repo.node_id,
    fullName: repo.full_name,
    description: blankToNull(repo.description),
    homepage: blankToNull(repo.homepage),
    language: repo.language,
    topics: [...repo.topics].sort(),
    stars: repo.stargazers_count,
    createdAt: new Date(repo.created_at),
    pushedAt: repo.pushed_at ? new Date(repo.pushed_at) : null,
    archived: repo.archived,
    fork: repo.fork,
  };
}

export function parseGithubRestRepo(body: string): GithubRepo {
  return fromRest(readJson('GitHub 仓库', RestRepo, body));
}

export function parseGithubSearch(body: string): { total: number; repos: GithubRepo[] } {
  const page = readJson('GitHub 搜索', SearchResponse, body);
  return { total: page.total_count, repos: page.items.map(fromRest) };
}

export async function searchGithubRepos(
  query: string,
  options: { sort: 'stars' | 'updated'; maxResults: number },
  ctx: FetchContext,
  token: string,
): Promise<GithubRepo[]> {
  const limit = Math.min(options.maxResults, SEARCH_LIMIT);
  // 每页条数固定，翻页的偏移才对得上
  const perPage = Math.min(PER_PAGE, limit);
  const found = new Map<string, GithubRepo>();
  for (let page = 1; found.size < limit; page += 1) {
    const params = new URLSearchParams({
      q: query,
      sort: options.sort,
      order: 'desc',
      per_page: String(perPage),
      page: String(page),
    });
    const body = await githubRest(`/search/repositories?${params}`, ctx, token);
    if (body === null) break;
    const { total, repos } = parseGithubSearch(body);
    // 翻页期间排序会变，同一个仓库可能出现在相邻两页
    for (const repo of repos) found.set(repo.githubId, repo);
    if (repos.length < perPage || page * perPage >= Math.min(total, SEARCH_LIMIT)) break;
  }
  return [...found.values()].slice(0, limit);
}

export async function fetchGithubRepo(
  fullName: string,
  ctx: FetchContext,
  token: string,
): Promise<GithubRepo | null> {
  const body = await githubRest(`/repos/${repoPath(fullName)}`, ctx, token);
  if (body === null) return null;
  const raw = readJson('GitHub 仓库', RestRepo, body);
  return raw.private ? null : fromRest(raw);
}

const REPO_FIELDS = `
  id
  nameWithOwner
  description
  homepageUrl
  primaryLanguage { name }
  repositoryTopics(first: ${TOPICS_LIMIT}) { nodes { topic { name } } }
  stargazerCount
  createdAt
  pushedAt
  isArchived
  isFork
  isPrivate`;

const NODES_QUERY = `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Repository { ${REPO_FIELDS} } } }`;

const GraphqlRepo = z.object({
  id: z.string(),
  nameWithOwner: z.string(),
  description: z.string().nullable(),
  homepageUrl: z.string().nullable(),
  primaryLanguage: z.object({ name: z.string() }).nullable(),
  repositoryTopics: z.object({
    nodes: z.array(z.object({ topic: z.object({ name: z.string() }) })),
  }),
  stargazerCount: z.number().int(),
  createdAt: z.iso.datetime(),
  pushedAt: z.iso.datetime().nullable(),
  isArchived: z.boolean(),
  isFork: z.boolean(),
  isPrivate: z.boolean(),
});
type GraphqlRepo = z.infer<typeof GraphqlRepo>;

/** 已删除、转私有的 id 在 nodes 里是 null，并各带一条 NOT_FOUND 错误 */
const NodesData = z.object({ nodes: z.array(GraphqlRepo.nullable()) });

function fromGraphql(repo: GraphqlRepo): GithubRepo {
  return {
    githubId: repo.id,
    fullName: repo.nameWithOwner,
    description: blankToNull(repo.description),
    homepage: blankToNull(repo.homepageUrl),
    language: repo.primaryLanguage?.name ?? null,
    // GraphQL 按仓库设置里的顺序给、REST 按字母排，都排一下两边才一样
    topics: repo.repositoryTopics.nodes.map((node) => node.topic.name).sort(),
    stars: repo.stargazerCount,
    createdAt: new Date(repo.createdAt),
    pushedAt: repo.pushedAt ? new Date(repo.pushedAt) : null,
    archived: repo.isArchived,
    fork: repo.isFork,
  };
}

function fromNodes(data: z.infer<typeof NodesData>): GithubRepo[] {
  return data.nodes
    .filter((node): node is GraphqlRepo => node !== null && !node.isPrivate)
    .map(fromGraphql);
}

export function parseGithubNodes(body: string): GithubRepo[] {
  return fromNodes(readGraphql(body, NodesData, ['NOT_FOUND']));
}

export async function fetchGithubReposByIds(
  ids: readonly string[],
  ctx: FetchContext,
  token: string,
): Promise<GithubRepo[]> {
  const repos: GithubRepo[] = [];
  for (let start = 0; start < ids.length; start += NODES_BATCH) {
    const batch = ids.slice(start, start + NODES_BATCH);
    const data = await githubGraphql(NODES_QUERY, { ids: batch }, NodesData, ctx, token, [
      'NOT_FOUND',
    ]);
    repos.push(...fromNodes(data));
  }
  return repos;
}
