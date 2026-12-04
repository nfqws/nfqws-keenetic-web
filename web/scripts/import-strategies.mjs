// Run with Node 22+: node scripts/import-strategies.mjs /path/to/nfqws-menu /path/to/nfqws2-keenetic
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseConfig } from '../src/utils/configParser.ts';

const source = resolve(process.argv[2]);
const core = resolve(process.argv[3], 'etc/nfqws2/blobs');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const coreBlobs = new Map(
  readdirSync(core)
    .filter((name) => name.endsWith('.bin'))
    .sort()
    .map((name) => [digest(readFileSync(join(core, name))), name]),
);
const coreLists = new Set(
  readdirSync(resolve(process.argv[3], 'etc/nfqws2/lists')).map(
    (name) => 'lists/' + name,
  ),
);
const googleDomains = readFileSync(
  join(source, 'strategies/lists/google.list'),
  'utf8',
)
  .split(/\r?\n/)
  .map((line) => line.replace(/#.*/, '').trim())
  .filter(Boolean);
if (
  !googleDomains.length ||
  googleDomains.some((domain) => !/^[a-z0-9.-]+$/i.test(domain))
) {
  throw new Error('Invalid domain in strategies/lists/google.list');
}
const output = new URL('../public/strategies/', import.meta.url);
const fields = [
  'NFQWS_ARGS',
  'NFQWS_ARGS_QUIC',
  'NFQWS_ARGS_UDP',
  'NFQWS_ARGS_CUSTOM',
];
const stock = parseConfig(
  readFileSync(resolve(process.argv[3], 'etc/nfqws2/nfqws2.conf'), 'utf8'),
);
const defaultPreset = {
  id: 'default',
  name: 'nfqws2-keenetic',
  base: stock.NFQWS_BASE_ARGS,
  args: Object.fromEntries(fields.map((key) => [key, stock[key]])),
};
const copiedLists = new Set();
const presets = [];
// Flowseal and community presets are ports of winws (zapret1) strategies, and
// winws --dpi-desync-split-pos is the length of the first part, while nfqws2
// pos= is the start of the next part: numeric positions need a +1 shift
// (marker positions match as-is). nfqws2 cannot split at the first byte:
// zapret-lib delete_pos_1 silently drops numeric pos=1 ("cannot split at the
// first byte") and fakedsplit refuses it as well, so winws pos=1 must become
// nfqws2 pos=2. For the community presets only the dead pos=1 is fixed;
// provenance of their other numeric positions is unknown. winws
// --dpi-desync-fake-wireguard applies to every wireguard message type, while
// nfqws2 matches them via distinct payloads, so a wireguard_initiation payload
// group needs response/cookie/keepalive too to replicate the original fake
// coverage. Drop this normalization once nfqws-menu ships corrected positions.
const flowsealIds = new Set([
  'general',
  'alt', 'alt2', 'alt3', 'alt4', 'alt5', 'alt6', 'alt7', 'alt8', 'alt9',
  'alt10', 'alt11', 'alt12', 'alt13',
  'exp',
  'fake_tls_auto', 'fake_tls_auto_alt', 'fake_tls_auto_alt2', 'fake_tls_auto_alt3',
  'simple_fake', 'simple_fake_alt', 'simple_fake_alt2',
]);
const shiftPosList = (list, full) =>
  list
    .split(',')
    .map((token) =>
      /^\d+$/.test(token)
        ? full
          ? String(Number(token) + 1)
          : token === '1'
            ? '2'
            : token
        : token,
    )
    .join(',');
const normalizePortedStrategy = (text, full) =>
  text
    .replace(/pos=([\w+,-]+)/g, (_, list) => `pos=${shiftPosList(list, full)}`)
    .replace(
      /--payload=wireguard_initiation(?![,\w])/g,
      '--payload=wireguard_initiation,wireguard_response,wireguard_cookie,wireguard_keepalive',
    );
for (const filename of readdirSync(`${source}/strategies/nfqws2`)
  .filter((name) => name.endsWith('.conf'))
  .sort()) {
  const config = parseConfig(
    readFileSync(`${source}/strategies/nfqws2/${filename}`, 'utf8'),
  );
  // Use the hostfakesplit implementation shipped with nfqws2 for ALT3 and ALT13.
  config.NFQWS_BASE_ARGS = config.NFQWS_BASE_ARGS.trimStart()
    .split('\n')
    .filter(
      (line) =>
        line.trim() !== '--lua-init=@/opt/etc/nfqws2/lua/flowseal-compat.lua',
    )
    .join('\n');
  const id = filename.slice(0, -5);
  for (const key of fields) {
    config[key] = config[key]
      .trimStart()
      .replace(
        /--hostlist=\/opt\/etc\/nfqws2\/lists\/google\.list(?=\s|$)/g,
        `--hostlist-domains=${googleDomains.join(',')}`,
      )
      .replaceAll(
        '--lua-desync=flowseal_hostfakesplit_alt1',
        '--lua-desync=hostfakesplit',
      );
    config[key] = normalizePortedStrategy(config[key], flowsealIds.has(id));
  }
  const preset = {
    id,
    name: id,
    base: config.NFQWS_BASE_ARGS,
    args: Object.fromEntries(fields.map((key) => [key, config[key]])),
  };
  const aliases = new Map();
  preset.base = [
    ...new Set(
      preset.base.split('\n').map((line) =>
        line.replace(
          /--blob=(\w+):@\/opt\/etc\/nfqws2\/blobs\/([\w.-]+)/g,
          (_, alias, filename) => {
            const file = coreBlobs.get(
              digest(readFileSync(join(source, 'strategies/blobs', filename))),
            );
            if (!file)
              throw new Error(`${filename}: missing from nfqws2-keenetic`);
            const name = file.slice(0, -4);
            aliases.set(alias, name);
            return `--blob=${name}:@/opt/etc/nfqws2/blobs/${file}`;
          },
        ),
      ),
    ),
  ].join('\n');
  for (const key of fields) {
    preset.args[key] = preset.args[key].replace(
      /((?:blob|seqovl_pattern|pattern|seqovl)=)([^:\s]+)/g,
      (_, parameter, value) =>
        parameter +
        value.replace(/\w+/g, (token) => aliases.get(token) ?? token),
    );
  }
  for (const value of Object.values(preset.args)) {
    for (const match of value.matchAll(
      /\/opt\/etc\/nfqws2\/(lists\/[\w.-]+)/g,
    )) {
      const target = match[1];
      if (coreLists.has(target) || copiedLists.has(target)) continue;
      const data = readFileSync(join(source, 'strategies', target));
      const file = new URL(target, output);
      mkdirSync(dirname(file.pathname), { recursive: true });
      writeFileSync(file, data);
      copiedLists.add(target);
    }
  }
  presets.push(preset);
}
writeFileSync(
  new URL('catalog.json', output),
  JSON.stringify(
    {
      source: 'https://github.com/rndnaame/nfqws-menu',
      revision: execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim(),
      defaultPreset,
      presets,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  `Imported ${presets.length} presets and ${copiedLists.size} dependencies`,
);
