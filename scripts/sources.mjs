/**
 * Registry of data sources the app can (re)build. One entry per snapshot that scripts/build.mjs
 * can refresh independently: a region directory (public/data/<id>/) or a set of global files.
 *
 * Used by scripts/build.mjs (CLI), scripts/data-admin-plugin.mjs (the in-app "Data" tab) and
 * mirrored by the types in src/types.ts (DataManifest).
 */
import { GEM_REGIONS } from './gem-regions.mjs';

/**
 * @typedef {object} Source
 * @property {string} id            snapshot id – region id or global file set name
 * @property {string} label
 * @property {'region'|'global'} kind
 * @property {'national'|'gem'|'world'} group
 * @property {string} script        module in scripts/ exporting build()
 * @property {unknown[]} [args]     arguments for build()
 * @property {string[]} outputs     paths under public/data that the build produces (dir or files)
 * @property {number} staleAfterDays  hint for the UI: when a snapshot is probably outdated
 * @property {string} [note]
 */

/** @type {Record<string, Source>} */
export const SOURCES = {
  no: {
    id: 'no', label: 'Norway – Sodir FactPages/FactMaps', kind: 'region', group: 'national',
    script: './fetch-sodir.mjs', outputs: ['no'], staleAfterDays: 45,
    note: 'Monthly production is published around the 20th of the following month.',
  },
  uk: {
    id: 'uk', label: 'United Kingdom – NSTA Open Data + PPRS', kind: 'region', group: 'national',
    script: './fetch-nsta.mjs', outputs: ['uk'], staleAfterDays: 45,
    note: 'Downloads ~136k PPRS production rows; takes a few minutes.',
  },
  ...Object.fromEntries(
    Object.entries(GEM_REGIONS).map(([id, r]) => [
      id,
      {
        id, label: `${r.name} – Global Energy Monitor`, kind: 'region', group: 'gem',
        script: './fetch-gem.mjs', args: [[id]], outputs: [id], staleAfterDays: 180,
        note: 'GEM feeds (~170 MB) are downloaded once into .cache/gem and reused for every GEM region.',
      },
    ]),
  ),
  countries: {
    id: 'countries', label: 'Country production & consumption – OWID / Energy Institute', kind: 'global', group: 'world',
    script: './fetch-countries.mjs', outputs: ['countries.json'], staleAfterDays: 180,
  },
  trade: {
    id: 'trade', label: 'Trade flows & country outlines – Energy Institute / Natural Earth', kind: 'global', group: 'world',
    script: './fetch-trade.mjs', outputs: ['countries.geojson', 'trade.json'], staleAfterDays: 365,
    note: 'The Energy Institute workbook is cached in .cache/ei; delete it to pick up a new edition.',
  },
  history: {
    id: 'history', label: 'Historical production 1859–today – OWID / EIA', kind: 'global', group: 'world',
    script: './fetch-history.mjs', outputs: ['history.json'], staleAfterDays: 180,
    note: 'Uses the country outlines from the trade snapshot for label points – build trade first.',
  },
};

export const GROUP_LABELS = { national: 'National regulators', gem: 'Global Energy Monitor regions', world: 'World energy' };

/** Named selections accepted by the CLI besides single source ids. */
export const GROUPS = {
  national: ['no', 'uk'],
  gem: Object.keys(GEM_REGIONS),
  world: ['countries', 'trade', 'history'],
  all: ['no', 'uk', ...Object.keys(GEM_REGIONS), 'countries', 'trade', 'history'],
};

/** Expand ids/group names into an ordered, de-duplicated list of source ids (build order = GROUPS.all order). */
export function expandSelection(args) {
  const picked = new Set();
  for (const a of args) {
    if (GROUPS[a]) GROUPS[a].forEach((id) => picked.add(id));
    else if (SOURCES[a]) picked.add(a);
    else throw new Error(`unknown source "${a}" – one of ${Object.keys(SOURCES).join(', ')} or ${Object.keys(GROUPS).join(', ')}`);
  }
  return GROUPS.all.filter((id) => picked.has(id));
}

/** Public, serialisable view of the registry for the UI. */
export const sourceList = () => Object.values(SOURCES).map(({ script, args, ...s }) => s);
