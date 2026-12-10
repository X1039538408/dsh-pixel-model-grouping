import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { groupChoices } from './group-choices.mjs';

const cwd = mkdtempSync(join(tmpdir(), 'dsh-pixel-selector-'));
const npm = process.env.npm_execpath;
const run = (cmd, args) => execFileSync(cmd, args, { cwd, timeout: 60_000, encoding: 'utf8' });
const selector = '@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5';
try {
  const [pkg] = JSON.parse(run(process.execPath, [npm, 'pack', selector, '--ignore-scripts', '--json']));
  const archive = join(cwd, pkg.filename);
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (digest !== 'a8c818554c837762eef9e39bca1195c106b3e6a89814d3a25b9b62491d1d07dd') {
    throw new Error('Unrecognized upstream model selector');
  }
  run('tar', ['-xf', archive, 'package/lib/client.js', 'package/LICENSE']);
  let source = run(process.execPath, [npm, 'exec', '--yes', '--package=prettier@3.8.1', '--', 'prettier', 'package/lib/client.js']);
  const once = (before, after) => {
    if (source.indexOf(before) === -1 || source.indexOf(before) !== source.lastIndexOf(before)) {
      throw new Error(`Patch anchor is missing or ambiguous: ${String(before).slice(0, 180)}`);
    }
    source = source.replace(before, () => after);
  };
  const block = (start, end, replacement) => {
    const i = source.indexOf(start);
    const j = source.indexOf(end, i + start.length);
    if (i < 0 || j < 0) throw new Error(`Missing block: ${start}`);
    once(source.slice(i, j), replacement);
  };
  // Keep the original route groups for selection and state; project only the displayed lists.
  once('    function orderModelProviders(groups) {', `    ${groupChoices.toString()}\n    function orderModelProviders(groups) {`);
  block('      const filteredGroups =', '      const currentVisibleIndex =', `      const displayGroups = (0, react.useMemo)(() => groupChoices(
        groups, group => group.provider.name, source => t('pixel.source.' + source),
      ), [groups, t]);
      const filteredGroups = (0, react.useMemo)(() => displayGroups.map(group => ({
        ...group, rows: (0, _deepseek_ai_dsh_client_ui_primitives.rankByName)(group.rows, showSearch ? query.trim() : ''),
      })).filter(group => group.rows.length > 0), [displayGroups, showSearch, query]);
      const visibleModels = (0, react.useMemo)(() => filteredGroups.flatMap(group =>
        group.rows.map(({ provider, model }) => ({ provider: provider.id, model: model.id })),
      ), [filteredGroups]);
`);
  once('      const waiting = currentChoice', `      const currentDisplay = displayGroups.flatMap(group => group.rows).find(({ provider, model }) =>
        provider.id === state.current?.provider && model.id === state.current.model,
      );
      const waiting = currentChoice`);
  once('currentChoice?.model.name ?? t(`trigger.fallback`)', 'currentDisplay?.name ?? t(`trigger.fallback`)');
  block('      const renderModelLabel =', '      let itemIndex =', (() => {
    const label = source.slice(source.indexOf('      const renderModelLabel ='), source.indexOf('      let itemIndex ='));
    return label.replace('(0, react_jsx_runtime.jsx)(`span`, {', '(0, react_jsx_runtime.jsxs)(`span`, {')
      .replace('children: renderSlot(', 'children: [placement === `option` ? null : currentDisplay?.prefix, renderSlot(')
      .replace(/\),\s*\}\);\s*$/, ')],\n        });\n');
  })());
  const renderStart = source.indexOf('children: filteredGroups.map(');
  const renderEnd = source.indexOf('filteredGroups.length === 0 &&', renderStart);
  if (renderStart < 0 || renderEnd < 0) throw new Error('Missing composer option renderer');
  const oldRender = source.slice(renderStart, renderEnd);
  const newRender = oldRender
    .replace('label: group.provider.name,', 'label: group.label,')
    .replace('group.models.map((model) => {', 'group.rows.map(({ provider, model, name, prefix }) => {')
    .replaceAll('group.id', 'provider.id')
    .replace('title: model.name,', 'title: name,')
    .replace(/children: \(0,\s*react_jsx_runtime.jsx\)\(`span`, \{(?=\s*className:\s*ModelSelect_module_css_default.modelName)/, 'children: (0, react_jsx_runtime.jsxs)(`span`, {')
    .replace(/children: renderModelLabel\(\s*group.provider,\s*model,\s*`option`,\s*selected,\s*\),/, 'children: [prefix, renderModelLabel(provider, model, `option`, selected)],')
    .replace(/^([ \t]+)model\.id,$/m, '$1rowId(provider.id, model.id),')
    .replace(/^([ \t]+)provider\.id,$/m, '$1group.key,');
  if (newRender.includes('group.provider') || !newRender.includes('group.key,') ||
      !newRender.includes('rowId(provider.id, model.id),') || !newRender.includes('title: name,') ||
      !newRender.includes('children: [prefix, renderModelLabel(provider, model, `option`, selected)]')) {
    throw new Error('Could not safely patch composer option renderer');
  }
  once(oldRender, newRender);
  block('      for (const group of orderModelProviders(directory.groups)) {', '      for (const failure of directory.failures)', `      const groups = groupChoices(
        orderModelProviders(directory.groups),
        group => group.id === 'deepseek-account' ? t('provider.account') : group.name,
        source => t('pixel.source.' + source),
      );
      for (const group of groups) {
        for (const { provider, model, name } of group.rows) rows.push({
          id: rowId(provider.id, model.id),
          label: name,
          group: { name: group.key, label: group.label },
          ...(directory.current?.provider === provider.id && directory.current.model === model.id
            ? { active: true } : {}),
        });
      }
`);
  once('() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }),', `() => {
          const source = {
            'pixel.source.native': 'Native', 'pixel.source.subscription': 'Subscription', 'pixel.source.api': 'API',
          };
          const dictionaries = Object.fromEntries(Object.entries({ zh, en, ja, es, fr, de, ru, pt })
            .map(([lang, words]) => [lang, { ...words, ...source, ...(lang === 'zh' ? {
              'pixel.source.native': '\\u539f\\u751f', 'pixel.source.subscription': '\\u63d2\\u4ef6',
            } : {}) }]));
          return ctx.locale.register(NS, dictionaries);
        },`);
  once('//# sourceMappingURL=client.js.map', '');
  mkdirSync('selector', { recursive: true });
  writeFileSync('selector/client.js', `/* Derived from ${selector}; see LICENSE. */\n${source}`);
  copyFileSync(join(cwd, 'package/LICENSE'), 'selector/LICENSE');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
