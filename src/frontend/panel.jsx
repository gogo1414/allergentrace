import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Stack, Inline, Text, Strong, Heading, Button, LoadingButton, Select, Textfield, TextArea, Label,
  SectionMessage, Lozenge, DynamicTable, EmptyState, Spinner, Link, User, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { FindingsTable, CountLine, errorText, plural, names, shortDate, STATUS_APPEARANCE } from './common.jsx';

const sectionStyle = xcss({ paddingBlockStart: 'space.200' });

function ChangeForm({ meta, factory, initial, onSubmit, busy }) {
  const [ingredientId, setIngredientId] = useState(initial?.ingredientId ?? '');
  const [supplier, setSupplier] = useState(initial?.supplier ?? '');
  const [contains, setContains] = useState(initial?.contains ?? []);
  const [mayContain, setMayContain] = useState(initial?.mayContain ?? []);
  const [specRef, setSpecRef] = useState(initial?.specRef ?? '');

  const allergenOptions = meta.allergens.map((a) => ({ label: a.name, value: a.code }));
  const ingOptions = factory.data.ingredients.map((i) => ({ label: `${i.name} (${i.supplier})`, value: i.id }));
  const current = factory.data.ingredients.find((i) => i.id === ingredientId);

  const pickIngredient = (opt) => {
    const id = opt?.value ?? '';
    setIngredientId(id);
    const ing = factory.data.ingredients.find((i) => i.id === id);
    if (ing) {
      setSupplier(ing.supplier);
      setContains(ing.contains);
      setMayContain(ing.mayContain);
    }
  };
  const loadScenario = (s) => {
    setIngredientId(s.change.ingredientId);
    setSupplier(s.change.supplier);
    setContains(s.change.contains);
    setMayContain(s.change.mayContain);
    setSpecRef(s.change.specRef ?? '');
  };
  const scenarios = meta.scenarios.filter((s) => factory.data.ingredients.some((i) => i.id === s.change.ingredientId));
  const toOpts = (codes) => allergenOptions.filter((o) => codes.includes(o.value));

  return (
    <Stack space="space.200">
      {scenarios.length > 0 && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text size="small" color="color.text.subtle">Sample changes:</Text>
          {scenarios.map((s) => (
            <Button key={s.id} appearance="subtle" onClick={() => loadScenario(s)}>{s.title}</Button>
          ))}
        </Inline>
      )}
      <Stack space="space.050">
        <Label labelFor="ingredient">Ingredient being changed</Label>
        <Select inputId="ingredient" options={ingOptions} value={ingOptions.find((o) => o.value === ingredientId) ?? null} onChange={pickIngredient} placeholder="Choose an ingredient" isSearchable />
        {current && (
          <Text size="small" color="color.text.subtle">
            Today: {current.supplier}; contains {names(current.contains, meta)}; may contain {names(current.mayContain, meta)}
          </Text>
        )}
      </Stack>
      <Stack space="space.050">
        <Label labelFor="supplier">Supplier after the change</Label>
        <Textfield id="supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
      </Stack>
      <Inline space="space.200" grow="fill">
        <Stack space="space.050" grow="fill">
          <Label labelFor="contains">New specification contains</Label>
          <Select inputId="contains" isMulti options={allergenOptions} value={toOpts(contains)} onChange={(v) => setContains((v ?? []).map((o) => o.value))} placeholder="None" />
        </Stack>
        <Stack space="space.050" grow="fill">
          <Label labelFor="maycontain">Supplier states may contain (cross-contact)</Label>
          <Select inputId="maycontain" isMulti options={allergenOptions.filter((o) => !contains.includes(o.value))} value={toOpts(mayContain.filter((c) => !contains.includes(c)))} onChange={(v) => setMayContain((v ?? []).map((o) => o.value))} placeholder="None" />
        </Stack>
      </Inline>
      <Stack space="space.050">
        <Label labelFor="spec">Specification reference</Label>
        <TextArea id="spec" value={specRef} onChange={(e) => setSpecRef(e.target.value)} placeholder="Spec sheet number, allergen statement wording" />
      </Stack>
      <Inline>
        <LoadingButton appearance="primary" isLoading={busy} isDisabled={!ingredientId}
          onClick={() => onSubmit({ ingredientId, supplier, contains, mayContain, specRef })}>
          Calculate impact
        </LoadingButton>
      </Inline>
    </Stack>
  );
}

function describeChange(sim, meta) {
  const parts = [];
  const nextSupplier = sim.change.supplier || sim.previousSupplier;
  if (nextSupplier !== sim.previousSupplier) parts.push(`supplier ${sim.previousSupplier} → ${nextSupplier}`);
  else parts.push(`same supplier (${sim.previousSupplier})`);
  const was = names(sim.previousContains, meta).replace('—', 'none');
  const now = names(sim.change.contains, meta).replace('—', 'none');
  parts.push(was === now ? `still contains ${now}` : `contains ${was} → ${now}`);
  return parts.join('; ');
}

function ImpactSummary({ sim, meta }) {
  const c = sim.counts;
  const nothing = !c.label && !c.supplier && !c.line && !c.resolved;
  return (
    <Stack space="space.150">
      <Text>
        <Strong>{sim.ingredientName}</Strong>{`: ${describeChange(sim, meta)}; affects ${plural(sim.affectedProducts.length, 'product')}.`}
      </Text>
      {nothing ? (
        <SectionMessage appearance="success" title="No allergen impact">
          <Text>No label, supplier or shared line finding changes. The change can be approved without allergen review tasks.</Text>
        </SectionMessage>
      ) : (
        <CountLine items={[
          { label: `${plural(c.labelProducts, 'product label')} to update`, appearance: 'removed', bold: true, show: c.label > 0 },
          { label: `${plural(c.lines, 'line')} to review`, appearance: 'moved', show: c.lines > 0 },
          { label: `${plural(c.supplier, 'supplier cross-contact review')}`, appearance: 'moved', show: c.supplier > 0 },
          { label: `${plural(c.resolved, 'finding')} resolved`, appearance: 'success', show: c.resolved > 0 },
        ]} />
      )}
    </Stack>
  );
}

function ProductCell({ f, sub }) {
  return (
    <Stack space="space.025">
      <Text>{f.productName}</Text>
      <Text size="small" color="color.text.subtlest">{sub}</Text>
    </Stack>
  );
}

function CompactTable({ head, rows }) {
  return (
    <DynamicTable
      head={{ cells: head.map((h, i) => ({ key: String(i), content: h })) }}
      rows={rows.map((r) => ({ key: r.key, cells: r.cells.map((c, i) => ({ key: String(i), content: c })) }))}
    />
  );
}

function ImpactDetail({ sim }) {
  const label = sim.labelGroups ?? sim.introduced.filter((f) => f.type === 'LABEL_MISSING');
  const supplier = sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT');
  const line = sim.introduced.filter((f) => f.type === 'LINE_CROSS_CONTACT');
  const other = sim.introduced.filter((f) => f.severity === 'info');
  const section = (title, note, table) => (
    <Box xcss={sectionStyle}>
      <Stack space="space.075">
        <Heading size="xsmall">{title}</Heading>
        <Text size="small" color="color.text.subtle">{note}</Text>
        {table}
      </Stack>
    </Box>
  );
  return (
    <Stack space="space.200">
      {label.length > 0 && section('Mandatory label updates',
        'The allergen is now an ingredient and is on these markets\' legal lists. Add it to the Contains statement.',
        <CompactTable head={['Product', 'Add', 'How it gets there']} rows={label.map((f) => ({
          key: f.key,
          cells: [<ProductCell f={f} sub={`${f.sku} / ${f.market}`} />, <Lozenge appearance="removed" isBold>{f.allergenName}</Lozenge>, <Text size="small">{f.source}</Text>],
        }))} />)}
      {supplier.length > 0 && section('Supplier cross-contact',
        'The supplier says the ingredient may contain this allergen. Risk-assess and verify the supplier. A "may contain" statement is voluntary.',
        <CompactTable head={['Product', 'May contain', 'Through']} rows={supplier.map((f) => ({
          key: f.key,
          cells: [<ProductCell f={f} sub={f.sku} />, <Lozenge appearance="moved">{f.allergenName}</Lozenge>, <Text size="small">{f.source}</Text>],
        }))} />)}
      {line.length > 0 && section('Shared line cross-contact',
        'A new allergen will run on these lines, outside their verified cleaning scope. Verify the cleaning removes it or change the run order.',
        <CompactTable head={['Product', 'Allergen', 'Line']} rows={line.map((f) => ({
          key: f.key,
          cells: [<ProductCell f={f} sub={f.sku} />, <Lozenge appearance="moved">{f.allergenName}</Lozenge>, <Text size="small">{f.lineName}</Text>],
        }))} />)}
      {other.length > 0 && section('Possible over-declaration', 'The label declares an allergen the recipe no longer contains. Review whether it is still needed.',
        <FindingsTable rows={other} showType={false} />)}
      {sim.resolved.length > 0 && section('Would no longer apply', 'These findings disappear with this change.',
        <FindingsTable rows={sim.resolved} />)}
    </Stack>
  );
}

function TaskTable({ tasks }) {
  return (
    <DynamicTable
      head={{ cells: [{ key: 'k', content: 'Task' }, { key: 's', content: 'Summary' }, { key: 'a', content: 'Assignee' }, { key: 'st', content: 'Status' }] }}
      rows={tasks.map((t) => ({
        key: t.issueKey,
        cells: [
          { key: 'k', content: <Link href={`/browse/${t.issueKey}`}>{t.issueKey}</Link> },
          { key: 's', content: <Text size="small">{t.summary}</Text> },
          { key: 'a', content: <Text size="small">{t.assignee ?? 'Unassigned'}</Text> },
          { key: 'st', content: <Lozenge appearance={STATUS_APPEARANCE[t.category] ?? 'default'}>{t.status}</Lozenge> },
        ],
      }))}
    />
  );
}

function App() {
  const [meta, setMeta] = useState(null);
  const [factory, setFactory] = useState(null);
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const [m, f, s] = await Promise.all([invoke('getMeta'), invoke('getFactory'), invoke('getChange')]);
      setMeta(m); setFactory(f); setState(s);
    } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { load(); }, []);

  const run = async (name, fn) => {
    setBusy(name); setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); }
    setBusy(null);
  };

  if (!meta || !factory || !state) {
    return error ? <SectionMessage appearance="error" title="Could not load AllergenTrace"><Text>{error}</Text></SectionMessage> : <Spinner label="Loading" />;
  }

  if (!factory.data.ingredients.length) {
    return (
      <EmptyState
        header="No recipes yet"
        description="AllergenTrace needs your ingredients, recipes, labels and production lines. Load the fictional sample factory to try it, or add your data on the AllergenTrace project page."
        primaryAction={<LoadingButton appearance="primary" isLoading={busy === 'sample'} onClick={() => run('sample', async () => { await invoke('loadSample'); await load(); })}>Load sample factory</LoadingButton>}
      />
    );
  }

  const stage = state.stage ?? 'draft';
  const sim = state.simulation;
  const errorBox = error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;

  if (stage === 'draft' || editing) {
    return (
      <Stack space="space.200">
        {errorBox}
        <Text color="color.text.subtle">Describe the ingredient or supplier change. AllergenTrace traces it through every recipe, label and shared production line.</Text>
        <ChangeForm meta={meta} factory={factory} initial={state.change} busy={busy === 'calc'}
          onSubmit={(change) => run('calc', async () => { const s = await invoke('saveSimulation', { change }); setState(s); setEditing(false); })} />
      </Stack>
    );
  }

  if (stage === 'assessed') {
    const hasTasks = sim.tasks.length > 0;
    return (
      <Stack space="space.200">
        {errorBox}
        <ImpactSummary sim={sim} meta={meta} />
        <Inline space="space.100">
          {hasTasks ? (
            <LoadingButton appearance="primary" isLoading={busy === 'tasks'} onClick={() => run('tasks', async () => setState(await invoke('createTasks')))}>
              Create {plural(sim.tasks.length, 'review task')}
            </LoadingButton>
          ) : (
            <LoadingButton appearance="primary" isLoading={busy === 'approve'} onClick={() => run('approve', async () => setState(await invoke('approve')))}>Approve change</LoadingButton>
          )}
          <Button appearance="subtle" onClick={() => setEditing(true)}>Edit change</Button>
        </Inline>
        <ImpactDetail sim={sim} />
        <Text size="small" color="color.text.subtlest">Assessed {shortDate(state.assessedAt)} against current master data. Findings are review prompts for your QA team, not legal advice.</Text>
      </Stack>
    );
  }

  const done = state.tasks.filter((t) => t.category === 'done').length;
  const total = state.tasks.length;

  if (stage === 'in-review') {
    const needed = [...new Set(sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').map((f) => f.allergen))];
    const decisions = state.supplierDecisions ?? {};
    const undecided = needed.filter((c) => !decisions[c]);
    const ready = done === total && !undecided.length;
    const blockedTitle = done < total
      ? `Approval blocked: ${total - done} of ${total} review tasks open`
      : `Approval blocked: record the supplier review outcome for ${names(undecided, meta)}`;
    return (
      <Stack space="space.200">
        {errorBox}
        <ImpactSummary sim={sim} meta={meta} />
        <SectionMessage appearance={ready ? 'success' : 'warning'} title={ready ? 'Ready to approve' : blockedTitle}>
          <Text>{ready ? 'Approving records the new specification, adds the declarations to the affected labels, applies the supplier review outcome and extends the cleaning scope of the reviewed lines.' : 'The change cannot be approved until every label, line and supplier review below is done and the supplier review outcome is recorded.'}</Text>
        </SectionMessage>
        <TaskTable tasks={state.tasks} />
        {needed.length > 0 && (
          <Stack space="space.100">
            <Heading size="xsmall">Supplier review outcome</Heading>
            <Text size="small" color="color.text.subtle">Precautionary labelling is voluntary. Record what the supplier review decided; it is applied to the affected labels on approval.</Text>
            {needed.map((code) => {
              const products = new Set(sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT' && f.allergen === code).map((f) => f.productId)).size;
              const chosen = decisions[code]?.outcome;
              const pick = (outcome) => run(`dec-${code}-${outcome}`, async () => setState(await invoke('setSupplierDecision', { allergen: code, outcome })));
              return (
                <Inline key={code} space="space.100" alignBlock="center">
                  <Text><Strong>{names([code], meta)}</Strong>{` (${plural(products, 'product')})`}</Text>
                  <LoadingButton appearance={chosen === 'pal' ? 'primary' : 'default'} isLoading={busy === `dec-${code}-pal`} onClick={() => pick('pal')}>Add "may contain"</LoadingButton>
                  <LoadingButton appearance={chosen === 'no-pal' ? 'primary' : 'default'} isLoading={busy === `dec-${code}-no-pal`} onClick={() => pick('no-pal')}>No statement needed</LoadingButton>
                  {chosen && <Lozenge appearance="success">Recorded</Lozenge>}
                </Inline>
              );
            })}
          </Stack>
        )}
        <Inline space="space.100">
          <LoadingButton appearance="primary" isDisabled={!ready} isLoading={busy === 'approve'}
            onClick={() => run('approve', async () => setState(await invoke('approve')))}>
            Approve and apply
          </LoadingButton>
          <LoadingButton appearance="subtle" isLoading={busy === 'refresh'} onClick={() => run('refresh', async () => setState(await invoke('getChange')))}>Refresh status</LoadingButton>
        </Inline>
        <ImpactDetail sim={sim} />
      </Stack>
    );
  }

  return (
    <Stack space="space.200">
      {errorBox}
      <SectionMessage appearance="success" title="Change approved">
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center"><Text>Approved {shortDate(state.approvedAt)} by</Text>{state.approvedBy?.accountId ? <User accountId={state.approvedBy.accountId} /> : <Text>an approver</Text>}</Inline>
          <Text>{`${plural(total, 'review task')} done. Master data now uses ${sim.change.supplier || sim.previousSupplier} for ${sim.ingredientName}.`}</Text>
          {Object.entries(state.supplierDecisions ?? {}).map(([code, d]) => (
            <Text key={code}>{`Supplier review outcome for ${names([code], meta)}: ${d.outcome === 'pal' ? '"may contain" added to the affected labels.' : 'no precautionary statement needed.'}`}</Text>
          ))}
        </Stack>
      </SectionMessage>
      <ImpactSummary sim={sim} meta={meta} />
      <TaskTable tasks={state.tasks} />
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
