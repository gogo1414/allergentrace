import React from 'react';
import { Lozenge, Text, DynamicTable, Stack, Inline, Strong } from '@forge/react';

export const SEVERITY_APPEARANCE = { critical: 'removed', review: 'moved', info: 'default' };
export const STATUS_APPEARANCE = { done: 'success', indeterminate: 'inprogress', new: 'default', missing: 'removed' };

export function errorText(e) {
  const m = String(e?.message ?? e ?? 'Something went wrong');
  return m.replace(/^Error:\s*/, '');
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function names(codes, meta) {
  if (!codes?.length) return '—';
  const byCode = Object.fromEntries((meta?.allergens ?? []).map((a) => [a.code, a.name]));
  return codes.map((c) => byCode[c] ?? c).join(', ');
}

export function shortDate(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}

// Findings table shared by the panel and the project page.
export function FindingsTable({ rows, showType = true, emptyText = 'Nothing to review.' }) {
  const head = {
    cells: [
      ...(showType ? [{ key: 'type', content: 'Finding' }] : []),
      { key: 'product', content: 'Product' },
      { key: 'allergen', content: 'Allergen' },
      { key: 'where', content: 'How it gets there' },
      { key: 'action', content: 'What to do' },
    ],
  };
  return (
    <DynamicTable
      head={head}
      emptyView={<Text>{emptyText}</Text>}
      rows={rows.map((f) => ({
        key: f.key,
        cells: [
          ...(showType ? [{ key: 'type', content: <Lozenge appearance={SEVERITY_APPEARANCE[f.severity]}>{f.typeLabel}</Lozenge> }] : []),
          { key: 'product', content: <Stack space="space.025"><Text>{f.productName}</Text><Text size="small" color="color.text.subtlest">{[f.sku, f.market].filter(Boolean).join(' / ')}</Text></Stack> },
          { key: 'allergen', content: <Strong>{f.allergenName}</Strong> },
          { key: 'where', content: <Text size="small">{f.source || '—'}</Text> },
          { key: 'action', content: <Text size="small">{f.action}</Text> },
        ],
      }))}
    />
  );
}

export function CountLine({ items }) {
  return (
    <Inline space="space.100" shouldWrap>
      {items.filter((i) => i.show !== false).map((i) => (
        <Lozenge key={i.label} appearance={i.appearance} isBold={i.bold}>{i.label}</Lozenge>
      ))}
    </Inline>
  );
}
