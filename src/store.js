import { kvs } from '@forge/kvs';

const FACTORY = 'factory-v1';
const SETTINGS = 'settings-v1';
const AUDIT = 'audit-v1';
const AUDIT_MAX = 200;

export const emptyFactory = () => ({ company: '', ingredients: [], recipes: [], lines: [] });

export async function getFactory() {
  return (await kvs.get(FACTORY)) ?? emptyFactory();
}

export async function setFactory(data) {
  await kvs.set(FACTORY, data);
}

export async function getSettings() {
  return (await kvs.get(SETTINGS)) ?? { labelOwner: null, lineOwner: null, qaOwner: null };
}

export async function setSettings(settings) {
  await kvs.set(SETTINGS, settings);
}

export async function getAudit() {
  return (await kvs.get(AUDIT)) ?? [];
}

export async function appendAudit(entry) {
  const log = await getAudit();
  log.unshift({ at: new Date().toISOString(), ...entry });
  await kvs.set(AUDIT, log.slice(0, AUDIT_MAX));
}
