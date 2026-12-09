export function domainFloor(position: number, domainCount: number): number {
  return Math.floor(position / (domainCount + 1));
}

export function balanceByDomain<T>(
  items: readonly T[],
  domainsOf: (item: T) => readonly string[],
  domains: readonly string[],
  limit: number = items.length,
): T[] {
  const n = domains.length;
  const counts = new Map(domains.map((domain) => [domain, 0]));
  const remaining = [...items];
  const picked: T[] = [];
  const has = (domain: string) => remaining.some((item) => domainsOf(item).includes(domain));

  while (picked.length < limit && remaining.length > 0) {
    const position = picked.length + 1;
    const checkpoint = Math.ceil(position / (n + 1)) * (n + 1);
    const floor = domainFloor(checkpoint, n);
    const short = domains.filter((domain) => (counts.get(domain) ?? 0) < floor && has(domain));
    const needed = short.reduce((sum, domain) => sum + floor - (counts.get(domain) ?? 0), 0);
    let index = 0;
    if (short.length > 0 && needed >= checkpoint - position + 1) {
      index = remaining.findIndex((item) => domainsOf(item).some((d) => short.includes(d)));
    }
    const [item] = remaining.splice(index, 1);
    picked.push(item!);
    for (const domain of domainsOf(item!)) {
      if (counts.has(domain)) counts.set(domain, counts.get(domain)! + 1);
    }
  }
  return picked;
}
