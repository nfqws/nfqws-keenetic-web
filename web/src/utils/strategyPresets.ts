import { parseConfig, type NfqwsConfig } from './configParser';

export const strategyKeys = [
  'NFQWS_ARGS',
  'NFQWS_ARGS_QUIC',
  'NFQWS_ARGS_UDP',
  'NFQWS_ARGS_CUSTOM',
] as const;

export type StrategyKey = (typeof strategyKeys)[number];
export type StrategyPreset = {
  id: string;
  name: string;
  base: string;
  args: Record<StrategyKey, string>;
};

export const defaultStrategyPreset = (
  content: string,
): StrategyPreset | undefined => {
  if (
    !['NFQWS_BASE_ARGS', 'NFQWS_ARGS'].every((key) =>
      new RegExp(`^${key}=`, 'm').test(content),
    )
  )
    return undefined;
  const config = parseConfig(content);
  return {
    id: 'default',
    name: 'nfqws2-keenetic',
    base: config.NFQWS_BASE_ARGS,
    args: Object.fromEntries(
      strategyKeys.map((key) => [key, config[key]]),
    ) as StrategyPreset['args'],
  };
};

const activeText = (text: string) =>
  text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

export const normalizeStrategy = (text: string) =>
  activeText(text).trim().replace(/\s+/g, ' ');

export function exceedsPortLimit(ports: string) {
  // xt_multiport counts both endpoints of each range toward its 15 slots.
  return (
    ports
      .split(',')
      .filter(Boolean)
      .reduce((slots, port) => slots + (port.includes(':') ? 2 : 1), 0) > 15
  );
}

function mergePorts(existing: string, required: string[]) {
  const ranges: [number, number][] = [];
  const other = new Set<string>();
  for (const port of [...existing.split(','), ...required]) {
    if (!port) continue;
    const match = /^(\d+)(?:[:-](\d+))?$/.exec(port);
    if (!match) {
      other.add(port);
      continue;
    }
    ranges.push([Number(match[1]), Number(match[2] ?? match[1])]);
  }
  ranges.sort(([a], [b]) => a - b);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1] + 1) {
      last[1] = Math.max(last[1], range[1]);
    } else {
      merged.push(range);
    }
  }
  return [
    ...merged.map(([lo, hi]) => (lo === hi ? String(lo) : `${lo}:${hi}`)),
    ...other,
  ].join(',');
}

export const applyStrategyPreset = (
  config: NfqwsConfig,
  key: StrategyKey,
  preset: StrategyPreset,
): NfqwsConfig => {
  const next = { ...config, [key]: preset.args[key] };
  const args = activeText(strategyKeys.map((field) => next[field]).join('\n'));
  const usesBlob = (alias: string) =>
    new RegExp(`(?:[=,#])${alias}(?=[: ,\\s]|$)`).test(args);
  const base = config.NFQWS_BASE_ARGS.split('\n');
  for (const option of activeText(preset.base).split(/\s+/).filter(Boolean)) {
    if (
      option.startsWith('--fastpath-workaround=') &&
      /(?:^|\s)--fastpath-workaround=/.test(activeText(base.join('\n')))
    ) {
      continue;
    }
    const alias = option.match(/^--blob=(\w+):/)?.[1];
    if (
      alias &&
      (!usesBlob(alias) ||
        activeText(base.join('\n'))
          .split(/\s+/)
          .some((arg) => arg.startsWith(`--blob=${alias}:`)))
    )
      continue;
    if (!base.some((line) => line.split(/\s+/).includes(option)))
      base.push(option);
  }
  next.NFQWS_BASE_ARGS = base.join('\n');
  // Add only ports used by this section; keep the user's existing firewall coverage.
  for (const protocol of ['tcp', 'udp'] as const) {
    const field = protocol === 'tcp' ? 'TCP_PORTS' : 'UDP_PORTS';
    const ports: string[] = [];
    for (const match of activeText(preset.args[key]).matchAll(
      new RegExp(`--filter-${protocol}=([0-9,:-]+)`, 'g'),
    )) {
      ports.push(...match[1].split(','));
    }
    if (ports.length) next[field] = mergePorts(config[field], ports);
  }
  return next;
};
