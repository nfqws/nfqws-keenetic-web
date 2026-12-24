export const activeText = (text: string) =>
  text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

// The source configs declare blobs for other profiles, including disabled ones.
export function strategyBaseOptions(base: string, args: string) {
  const active = activeText(args);
  const blobs = new Set<string>();
  for (const [, value] of active.matchAll(
    /:(?:blob|seqovl_pattern|pattern|seqovl)=([^:\s]+)/g,
  )) {
    for (const name of value.match(/\w+/g) ?? []) blobs.add(name);
  }

  return activeText(base)
    .split(/\s+/)
    .filter((option) => {
      const alias = option.match(/^--blob=(\w+):/)?.[1];
      if (alias) return blobs.has(alias);
      if (option.endsWith('/lua/quic-upgrade.lua'))
        return /--lua-desync=quic_upgrade(?=[:\s]|$)/.test(active);
      return Boolean(option);
    });
}
