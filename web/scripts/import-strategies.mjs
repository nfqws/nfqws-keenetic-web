// Run with Node 22+: node scripts/import-strategies.mjs /path/to/nfqws-menu /path/to/nfqws2-keenetic
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseConfig } from '../src/utils/configParser.ts';
import { strategyBaseOptions } from '../src/utils/strategyOptions.ts';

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
for (const filename of readdirSync(`${source}/strategies/nfqws2`)
  .filter((name) => name.endsWith('.conf'))
  .sort()) {
  const config = parseConfig(
    readFileSync(`${source}/strategies/nfqws2/${filename}`, 'utf8'),
  );
  // rndnaame/nfqws-menu#49: rtk_mmsk also references a missing, hyphenated copy.
  if (filename === 'rtk_mmsk.conf') {
    const exclude = '--ipset-exclude=/opt/etc/nfqws2/lists/ipset_exclude.list';
    config.NFQWS_ARGS_CUSTOM = config.NFQWS_ARGS_CUSTOM.replace(
      `${exclude}\n--ipset-exclude=/opt/etc/nfqws2/lists/ipset-exclude.list`,
      exclude,
    );
  }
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
  }
  const id = filename.slice(0, -5);
  const preset = {
    id,
    name: id,
    base: config.NFQWS_BASE_ARGS,
    args: Object.fromEntries(fields.map((key) => [key, config[key]])),
  };
  const aliases = new Map();
  const options = strategyBaseOptions(
    preset.base,
    Object.values(preset.args).join('\n'),
  );
  const base = new Set();
  for (const option of options) {
    // Older presets can use the native hostfakesplit implementation.
    if (option === '--lua-init=@/opt/etc/nfqws2/lua/flowseal-compat.lua')
      continue;
    // EXP only uses zero256 in a commented-out game profile.
    if (option === '--lua-init=zero256=string.rep(string.char(0),256)')
      continue;
    // Different presets use the same zero4 alias for different byte sequences.
    const inline = option.match(/^--blob=(\w+):(0x[\da-f]+)$/i);
    if (inline) {
      aliases.set(inline[1], inline[2]);
      continue;
    }
    const blob = option.match(
      /^--blob=(\w+):@\/opt\/etc\/nfqws2\/blobs\/([\w.-]+)$/,
    );
    if (!blob) {
      base.add(option);
      continue;
    }
    const [, alias, filename] = blob;
    const file = coreBlobs.get(
      digest(readFileSync(join(source, 'strategies/blobs', filename))),
    );
    if (!file) throw new Error(`${filename}: missing from nfqws2-keenetic`);
    const name = file.slice(0, -4);
    aliases.set(alias, name);
    base.add(`--blob=${name}:@/opt/etc/nfqws2/blobs/${file}`);
  }
  preset.base = [...base].join('\n');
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
