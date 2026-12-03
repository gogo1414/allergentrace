import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Text, Strong, Heading, Button, LoadingButton, Select, Label, Textfield,
  SectionMessage, Lozenge, DynamicTable, EmptyState, Spinner, Tabs, Tab, TabList, TabPanel, UserPicker, Tooltip, TextArea, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { FindingsTable, CountLine, errorText, plural, names, shortDate } from './common.jsx';

const pad = xcss({ paddingBlockStart: 'space.200' });
const editBox = xcss({ padding: 'space.200', backgroundColor: 'color.background.neutral' });

const SHORT = {
  MILK: 'Milk', EGG: 'Egg', FISH: 'Fish', CRUSTACEAN: 'Crust.', MOLLUSC: 'Moll.', TREE_NUT: 'Tree nut', PEANUT: 'Peanut',
  WHEAT: 'Wheat', GLUTEN_CEREAL: 'Gluten', SOY: 'Soy', SESAME: 'Sesame', CELERY: 'Celery', MUSTARD: 'Mustard', SULPHITE: 'Sulph.', LUPIN: 'Lupin',
};

function Matrix({ factory, meta }) {
  const findings = factory.summary.findings;
  const used = meta.allergens.map((a) => a.code).filter((code) =>
    factory.profiles.some((p) => p.contains.includes(code) || p.mayContain.includes(code)
      || findings.some((f) => f.productId === p.id && f.allergen === code)));
  const cell = (p, code) => {
    const fs = findings.filter((f) => f.productId === p.id && f.allergen === code);
    const missing = fs.filter((f) => f.type === 'LABEL_MISSING').map((f) => f.market);
    if (missing.length) return <Tooltip content={fs[0].source}><Lozenge appearance="removed" isBold>{`Undeclared ${missing.join(' ')}`}</Lozenge></Tooltip>;
    if (p.contains.includes(code)) {
      const regulated = p.markets.filter((m) => meta.regimes.find((r) => r.market === m)?.allergens.includes(code));
      return <Tooltip content={p.containsPaths[code]}><Lozenge appearance={regulated.length ? 'default' : 'neutral'}>{regulated.length ? 'Contains' : 'Present'}</Lozenge></Tooltip>;
    }
    const line = fs.find((f) => f.type === 'LINE_CROSS_CONTACT');
    if (line) return <Tooltip content={line.source}><Lozenge appearance="moved">Line risk</Lozenge></Tooltip>;
    const sup = fs.find((f) => f.type === 'SUPPLIER_CROSS_CONTACT');
    if (sup || p.mayContain.includes(code)) return <Lozenge appearance="moved">May contain</Lozenge>;
    const over = fs.find((f) => f.type === 'OVER_DECLARED');
    if (over) return <Lozenge appearance="default">Over-declared</Lozenge>;
    return <Text color="color.text.subtlest">—</Text>;
  };
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'p', content: 'Product', isSortable: true },
        { key: 'm', content: 'Markets' },
        ...used.map((c) => ({ key: c, content: SHORT[c] ?? c })),
      ] }}
      rows={factory.profiles.map((p) => ({
        key: p.id,
        cells: [
          { key: 'p', content: <Stack space="space.025"><Text>{p.name}</Text><Text size="small" color="color.text.subtlest">{`${p.sku} / ${p.lines.join(', ')}`}</Text></Stack>, sortKey: p.name },
          { key: 'm', content: <Text size="small">{p.markets.join(', ')}</Text> },
          ...used.map((c) => ({ key: c, content: cell(p, c) })),
        ],
      }))}
    />
  );
}

function Overview({ factory, meta, onSaved }) {
  const c = factory.summary.counts;
  const label = factory.summary.findings.filter((f) => f.type === 'LABEL_MISSING');
  const others = factory.summary.findings.filter((f) => f.type !== 'LABEL_MISSING');
  return (
    <Stack space="space.200">
      {label.length === 0 && others.length === 0 ? (
        <SectionMessage appearance="success" title={`All ${plural(c.products, 'product')} match their labels and line cleaning scope`}>
          <Text>{`Checked against ${meta.regimes.map((r) => r.market).join(', ')} legal allergen lists for every market each product is sold in.`}</Text>
        </SectionMessage>
      ) : (
        <CountLine items={[
          { label: `${plural(new Set(label.map((f) => f.productId)).size, 'product')} with undeclared allergens`, appearance: 'removed', bold: true, show: label.length > 0 },
          { label: `${plural(others.filter((f) => f.severity === 'review').length, 'cross-contact review')}`, appearance: 'moved', show: others.some((f) => f.severity === 'review') },
          { label: `${plural(others.filter((f) => f.severity === 'info').length, 'possible over-declaration')}`, appearance: 'default', show: others.some((f) => f.severity === 'info') },
        ]} />
      )}
      <Matrix factory={factory} meta={meta} />
      <SupplierDecisions findings={factory.summary.findings.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT')} onSaved={onSaved} />
      {factory.summary.findings.filter((f) => f.type !== 'SUPPLIER_CROSS_CONTACT').length > 0 && (
        <Box xcss={pad}>
          <Heading size="xsmall">Open findings</Heading>
          <FindingsTable rows={factory.summary.findings.filter((f) => f.type !== 'SUPPLIER_CROSS_CONTACT')} />
        </Box>
      )}
      <Text size="small" color="color.text.subtlest">{meta.regimes.map((r) => `${r.market}: ${r.citation}`).join('. ')}. Findings are review prompts, not legal advice.</Text>
    </Stack>
  );
}

function SupplierDecisions({ findings, onSaved }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  if (!findings.length) return null;
  const decide = async (f, outcome) => {
    setBusy(`${f.key}:${outcome}`); setError(null);
    try { await invoke('recordAssessment', { productId: f.productId, allergen: f.allergen, outcome }); await onSaved(); } catch (e) { setError(errorText(e)); }
    setBusy(null);
  };
  return (
    <Box xcss={pad}>
      <Stack space="space.100">
        <Heading size="xsmall">Supplier cross-contact decisions</Heading>
        <Text size="small" color="color.text.subtle">After a risk assessment, record whether the label should carry a precautionary statement. Precautionary labelling is voluntary in the US, EU and UK. The decision applies until the supplier changes.</Text>
        {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
        <DynamicTable
          head={{ cells: [{ key: 'p', content: 'Product' }, { key: 'a', content: 'Allergen' }, { key: 's', content: 'Source' }, { key: 'd', content: 'Decision' }] }}
          rows={findings.map((f) => ({
            key: f.key,
            cells: [
              { key: 'p', content: <Stack space="space.025"><Text>{f.productName}</Text><Text size="small" color="color.text.subtlest">{f.sku}</Text></Stack> },
              { key: 'a', content: <Lozenge appearance="moved">{f.allergenName}</Lozenge> },
              { key: 's', content: <Text size="small">{f.source}</Text> },
              { key: 'd', content: (
                <Inline space="space.050" shouldWrap>
                  <LoadingButton isLoading={busy === `${f.key}:pal`} onClick={() => decide(f, 'pal')}>Add "may contain"</LoadingButton>
                  <LoadingButton appearance="subtle" isLoading={busy === `${f.key}:no-pal`} onClick={() => decide(f, 'no-pal')}>No statement needed</LoadingButton>
                </Inline>
              ) },
            ],
          }))}
        />
      </Stack>
    </Box>
  );
}

const TABLE_KEYS = [
  ['ingredients', 'Ingredients'],
  ['recipes', 'Recipes (one row per component)'],
  ['labels', 'Labels (one row per product and market)'],
  ['lines', 'Production lines'],
];

function ImportData({ factory, onSaved }) {
  const [tables, setTables] = useState({ ingredients: '', recipes: '', labels: '', lines: '' });
  const [company, setCompany] = useState(factory.data.company || '');
  const [templates, setTemplates] = useState(null);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const set = (k, v) => { setTables({ ...tables, [k]: v }); setCheck(null); setDone(null); };
  const run = async (name, fn) => { setBusy(name); setError(null); try { await fn(); } catch (e) { setError(errorText(e)); } setBusy(null); };
  const fillCurrent = () => run('fill', async () => { const r = await invoke('exportData'); setTables(r.tables); setTemplates(r.templates); setCheck(null); });
  const validate = () => run('check', async () => setCheck(await invoke('importPreview', { tables, company })));
  const apply = () => run('apply', async () => { await invoke('importApply', { tables, company }); setDone('Imported. The overview now shows your data.'); setCheck(null); await onSaved(); });
  return (
    <Stack space="space.200">
      <Text>Paste each table from a spreadsheet, header row first. Tab-separated (copied from Excel or Sheets) and comma-separated both work. Allergens can be written in plain words, for example "milk; soy lecithin". Start from your current data to see the format.</Text>
      <Inline space="space.100" shouldWrap>
        <LoadingButton isLoading={busy === 'fill'} onClick={fillCurrent}>Start from current data</LoadingButton>
      </Inline>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {done && <SectionMessage appearance="success"><Text>{done}</Text></SectionMessage>}
      <Stack space="space.050">
        <Label labelFor="imp-company">Company or site name</Label>
        <Textfield id="imp-company" value={company} onChange={(e) => setCompany(e.target.value)} />
      </Stack>
      {TABLE_KEYS.map(([k, title]) => (
        <Stack key={k} space="space.050">
          <Label labelFor={`imp-${k}`}>{title}</Label>
          <TextArea id={`imp-${k}`} value={tables[k]} onChange={(e) => set(k, e.target.value)} placeholder={(templates?.[k] ?? []).join('\t') || 'Paste with a header row'} />
        </Stack>
      ))}
      <Inline space="space.100">
        <LoadingButton appearance="primary" isLoading={busy === 'check'} onClick={validate}>Check data</LoadingButton>
        <LoadingButton appearance="warning" isDisabled={!check?.ok} isLoading={busy === 'apply'} onClick={apply}>Replace current data</LoadingButton>
      </Inline>
      {check && (check.ok ? (
        <SectionMessage appearance="success" title="Ready to import">
          <Text>{`${plural(check.counts.ingredients, 'ingredient')}, ${plural(check.counts.intermediates, 'intermediate')}, ${plural(check.counts.products, 'product')}, ${plural(check.counts.lines, 'line')}. ${check.findings ? `${plural(check.findings.label, 'undeclared allergen')} and ${plural(check.findings.review, 'cross-contact review')} will show after import.` : ''}`}</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="error" title={`${plural(check.errors.length, 'problem')} to fix`}>
          <Stack space="space.050">{check.errors.map((e, i) => <Text key={i} size="small">{e}</Text>)}</Stack>
        </SectionMessage>
      ))}
      {check?.warnings?.length > 0 && (
        <SectionMessage appearance="warning" title="Check these">
          <Stack space="space.050">{check.warnings.map((w, i) => <Text key={i} size="small">{w}</Text>)}</Stack>
        </SectionMessage>
      )}
    </Stack>
  );
}

function AllergenSelect({ id, label, meta, value, onChange, exclude = [] }) {
  const opts = meta.allergens.filter((a) => !exclude.includes(a.code)).map((a) => ({ label: a.name, value: a.code }));
  return (
    <Stack space="space.050" grow="fill">
      <Label labelFor={id}>{label}</Label>
      <Select inputId={id} isMulti options={opts} value={opts.filter((o) => value.includes(o.value))} onChange={(v) => onChange((v ?? []).map((o) => o.value))} placeholder="None" />
    </Stack>
  );
}

function Ingredients({ factory, meta, onSaved }) {
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const start = (i) => { setEditId(i.id); setForm({ supplier: i.supplier, contains: i.contains, mayContain: i.mayContain }); setError(null); };
  const save = async () => {
    setBusy(true); setError(null);
    try { await invoke('saveIngredient', { id: editId, ...form }); setEditId(null); await onSaved(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  const editing = factory.data.ingredients.find((i) => i.id === editId);
  return (
    <Stack space="space.200">
      <SectionMessage appearance="information">
        <Text>Editing here changes master data immediately and is recorded in the change log. For a real supplier or specification change, raise a Jira work item and use the Allergen impact panel so the review tasks and approval are tracked.</Text>
      </SectionMessage>
      {editing && form && (
        <Box xcss={editBox}>
          <Stack space="space.150">
            <Heading size="xsmall">{editing.name}</Heading>
            {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
            <Stack space="space.050"><Label labelFor="sup">Supplier</Label><Textfield id="sup" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Stack>
            <Inline space="space.200" grow="fill">
              <AllergenSelect id="ic" label="Contains" meta={meta} value={form.contains} onChange={(v) => setForm({ ...form, contains: v })} />
              <AllergenSelect id="im" label="May contain (supplier cross-contact)" meta={meta} value={form.mayContain} exclude={form.contains} onChange={(v) => setForm({ ...form, mayContain: v })} />
            </Inline>
            <Inline space="space.100">
              <LoadingButton appearance="primary" isLoading={busy} onClick={save}>Save</LoadingButton>
              <Button appearance="subtle" onClick={() => setEditId(null)}>Cancel</Button>
            </Inline>
          </Stack>
        </Box>
      )}
      <DynamicTable
        head={{ cells: [{ key: 'n', content: 'Ingredient', isSortable: true }, { key: 's', content: 'Supplier', isSortable: true }, { key: 'c', content: 'Contains' }, { key: 'm', content: 'May contain' }, { key: 'u', content: 'Products' }, { key: 'e', content: '' }] }}
        rows={factory.data.ingredients.map((i) => ({
          key: i.id,
          cells: [
            { key: 'n', content: <Text>{i.name}</Text>, sortKey: i.name },
            { key: 's', content: <Text size="small">{i.supplier}</Text>, sortKey: i.supplier },
            { key: 'c', content: <Text size="small">{names(i.contains, meta)}</Text> },
            { key: 'm', content: <Text size="small">{names(i.mayContain, meta)}</Text> },
            { key: 'u', content: <Text size="small">{String(factory.usage[i.id] ?? 0)}</Text> },
            { key: 'e', content: <Button appearance="subtle" onClick={() => start(i)}>Edit</Button> },
          ],
        }))}
      />
    </Stack>
  );
}

function Lines({ factory, meta, onSaved }) {
  const [editId, setEditId] = useState(null);
  const [scope, setScope] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const carried = (lineId) => {
    const line = factory.data.lines.find((l) => l.id === lineId);
    const prods = factory.profiles.filter((p) => p.lines.includes(line.name));
    return { prods, allergens: [...new Set(prods.flatMap((p) => p.contains))] };
  };
  const save = async () => {
    setBusy(true); setError(null);
    try { await invoke('saveLine', { id: editId, cleaningValidated: scope, validatedOn: new Date().toISOString().slice(0, 10) }); setEditId(null); await onSaved(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  const editing = factory.data.lines.find((l) => l.id === editId);
  return (
    <Stack space="space.200">
      {editing && (
        <Box xcss={editBox}>
          <Stack space="space.150">
            <Heading size="xsmall">{`${editing.name}: verified cleaning scope`}</Heading>
            {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
            <AllergenSelect id="ls" label="Allergens the cleaning procedure has been shown to remove" meta={meta} value={scope} onChange={setScope} />
            <Inline space="space.100">
              <LoadingButton appearance="primary" isLoading={busy} onClick={save}>Save</LoadingButton>
              <Button appearance="subtle" onClick={() => setEditId(null)}>Cancel</Button>
            </Inline>
          </Stack>
        </Box>
      )}
      <DynamicTable
        head={{ cells: [{ key: 'n', content: 'Line' }, { key: 'p', content: 'Products' }, { key: 'a', content: 'Allergens on line' }, { key: 'c', content: 'Cleaning scope' }, { key: 'g', content: 'Gap' }, { key: 'd', content: 'Verified' }, { key: 'e', content: '' }] }}
        rows={factory.data.lines.map((l) => {
          const { prods, allergens } = carried(l.id);
          const gap = factory.summary.findings.filter((f) => f.type === 'LINE_CROSS_CONTACT' && f.lineId === l.id);
          const gapCodes = [...new Set(gap.map((f) => f.allergen))];
          return {
            key: l.id,
            cells: [
              { key: 'n', content: <Text>{l.name}</Text> },
              { key: 'p', content: <Text size="small">{prods.map((p) => p.name).join(', ') || '—'}</Text> },
              { key: 'a', content: <Text size="small">{names(allergens, meta)}</Text> },
              { key: 'c', content: <Text size="small">{names(l.cleaningValidated, meta)}</Text> },
              { key: 'g', content: gapCodes.length ? <Lozenge appearance="moved">{names(gapCodes, meta)}</Lozenge> : <Lozenge appearance="success">None</Lozenge> },
              { key: 'd', content: <Text size="small">{shortDate(l.validatedOn)}</Text> },
              { key: 'e', content: <Button appearance="subtle" onClick={() => { setEditId(l.id); setScope(l.cleaningValidated); }}>Edit</Button> },
            ],
          };
        })}
      />
    </Stack>
  );
}

function Labels({ factory, meta, onSaved }) {
  const [productId, setProductId] = useState(null);
  const [market, setMarket] = useState(null);
  const [contains, setContains] = useState([]);
  const [may, setMay] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const p = factory.profiles.find((x) => x.id === productId);
  const pick = (pid, m) => {
    const prof = factory.profiles.find((x) => x.id === pid);
    setProductId(pid); setMarket(m);
    setContains(prof?.labels?.[m]?.contains ?? []); setMay(prof?.labels?.[m]?.mayContain ?? []);
  };
  const save = async () => {
    setBusy(true); setError(null);
    try { await invoke('saveLabel', { productId, market, contains, mayContain: may }); setProductId(null); await onSaved(); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };
  return (
    <Stack space="space.200">
      {p && (
        <Box xcss={editBox}>
          <Stack space="space.150">
            <Heading size="xsmall">{`${p.name}: ${market} label`}</Heading>
            {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
            <Inline space="space.200" grow="fill">
              <AllergenSelect id="lc" label="Contains statement" meta={meta} value={contains} onChange={setContains} />
              <AllergenSelect id="lm" label="Precautionary (may contain)" meta={meta} value={may} onChange={setMay} />
            </Inline>
            <Inline space="space.100">
              <LoadingButton appearance="primary" isLoading={busy} onClick={save}>Save</LoadingButton>
              <Button appearance="subtle" onClick={() => setProductId(null)}>Cancel</Button>
            </Inline>
          </Stack>
        </Box>
      )}
      <DynamicTable
        head={{ cells: [{ key: 'p', content: 'Product' }, { key: 'm', content: 'Market' }, { key: 'c', content: 'Contains statement' }, { key: 'pal', content: 'May contain' }, { key: 'e', content: '' }] }}
        rows={factory.profiles.flatMap((x) => x.markets.map((m) => ({
          key: `${x.id}-${m}`,
          cells: [
            { key: 'p', content: <Text>{x.name}</Text> },
            { key: 'm', content: <Text size="small">{m}</Text> },
            { key: 'c', content: <Text size="small">{names(x.labels?.[m]?.contains, meta)}</Text> },
            { key: 'pal', content: <Text size="small">{names(x.labels?.[m]?.mayContain, meta)}</Text> },
            { key: 'e', content: <Button appearance="subtle" onClick={() => pick(x.id, m)}>Edit</Button> },
          ],
        })))}
      />
    </Stack>
  );
}

function ChangeLog() {
  const [log, setLog] = useState(null);
  useEffect(() => { invoke('getAudit').then(setLog).catch(() => setLog([])); }, []);
  if (!log) return <Spinner label="Loading" />;
  return (
    <DynamicTable
      emptyView={<Text>No changes recorded yet.</Text>}
      head={{ cells: [{ key: 'd', content: 'When' }, { key: 'i', content: 'Work item' }, { key: 't', content: 'What changed' }] }}
      rows={log.map((e, n) => ({
        key: `${e.at}-${n}`,
        cells: [
          { key: 'd', content: <Text size="small">{e.at.replace('T', ' ').slice(0, 16)}</Text> },
          { key: 'i', content: <Text size="small">{e.issueKey ?? '—'}</Text> },
          { key: 't', content: <Text size="small">{e.text}</Text> },
        ],
      }))}
    />
  );
}

function Settings({ factory, onSaved }) {
  const [s, setS] = useState(factory.settings);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const act = async (name, fn, done) => {
    setBusy(name); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: done }); await onSaved(); } catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    setBusy(null);
  };
  return (
    <Stack space="space.300">
      {msg && <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage>}
      <Stack space="space.150">
        <Heading size="xsmall">Who gets the review tasks</Heading>
        <UserPicker name="labelOwner" label="Label updates" defaultValue={s.labelOwner ?? undefined} onChange={(u) => setS({ ...s, labelOwner: u?.id ?? null })} />
        <UserPicker name="lineOwner" label="Line cleaning reviews" defaultValue={s.lineOwner ?? undefined} onChange={(u) => setS({ ...s, lineOwner: u?.id ?? null })} />
        <UserPicker name="qaOwner" label="Supplier cross-contact reviews" defaultValue={s.qaOwner ?? undefined} onChange={(u) => setS({ ...s, qaOwner: u?.id ?? null })} />
        <Inline><LoadingButton appearance="primary" isLoading={busy === 'save'} onClick={() => act('save', () => invoke('saveSettings', s), 'Saved.')}>Save assignees</LoadingButton></Inline>
      </Stack>
      <Stack space="space.150">
        <Heading size="xsmall">Data</Heading>
        <Text>{`${plural(factory.summary.counts.ingredients, 'ingredient')}, ${plural(factory.summary.counts.products, 'product')}, ${plural(factory.summary.counts.lines, 'line')}.`}</Text>
        <Inline space="space.100">
          <LoadingButton isLoading={busy === 'sample'} onClick={() => act('sample', () => invoke('loadSample'), 'Sample factory loaded.')}>Load sample factory</LoadingButton>
          <LoadingButton appearance="danger" isLoading={busy === 'clear'} onClick={() => act('clear', () => invoke('clearFactory'), 'All factory data cleared.')}>Clear all data</LoadingButton>
        </Inline>
        <Text size="small" color="color.text.subtlest">Loading the sample replaces current data. The sample company, suppliers and products are fictional.</Text>
      </Stack>
    </Stack>
  );
}

function App() {
  const [meta, setMeta] = useState(null);
  const [factory, setFactory] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const [m, f] = await Promise.all([invoke('getMeta'), invoke('getFactory')]);
      setMeta(m); setFactory(f); setError(null);
    } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  if (error) return <SectionMessage appearance="error" title="Could not load AllergenTrace"><Text>{error}</Text></SectionMessage>;
  if (!meta || !factory) return <Spinner label="Loading" />;

  if (!factory.data.ingredients.length) {
    return (
      <EmptyState
        header="Trace every allergen from ingredient to label"
        description="AllergenTrace keeps your ingredients, nested recipes, market labels and production lines, checks them against US, EU and UK allergen lists, and turns ingredient changes in Jira into review tasks. Start with the fictional sample factory."
        primaryAction={<LoadingButton appearance="primary" isLoading={busy} onClick={async () => { setBusy(true); await invoke('loadSample'); await load(); setBusy(false); }}>Load sample factory</LoadingButton>}
      />
    );
  }

  return (
    <Stack space="space.200">
      <Text size="small" color="color.text.subtle">{factory.data.company || 'Your factory'}</Text>
      <Tabs id="at-tabs" shouldUnmountTabPanelOnChange>
        <TabList>
          <Tab>Overview</Tab>
          <Tab>Ingredients</Tab>
          <Tab>Labels</Tab>
          <Tab>Lines</Tab>
          <Tab>Import</Tab>
          <Tab>Change log</Tab>
          <Tab>Settings</Tab>
        </TabList>
        <TabPanel><Box xcss={pad}><Overview factory={factory} meta={meta} onSaved={load} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Ingredients factory={factory} meta={meta} onSaved={load} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Labels factory={factory} meta={meta} onSaved={load} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Lines factory={factory} meta={meta} onSaved={load} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><ImportData factory={factory} onSaved={load} /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><ChangeLog /></Box></TabPanel>
        <TabPanel><Box xcss={pad}><Settings factory={factory} onSaved={load} /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
