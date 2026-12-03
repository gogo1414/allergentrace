import api, { route } from '@forge/api';

export const CHANGE_PROPERTY = 'allergentrace-change';

async function jira(asUser, path, options = {}) {
  const client = asUser ? api.asUser() : api.asApp();
  const res = await client.requestJira(path, {
    ...options,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Jira ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

export async function getChangeProperty(issueKey) {
  try {
    const res = await jira(false, route`/rest/api/3/issue/${issueKey}/properties/${CHANGE_PROPERTY}`);
    return res?.value ?? null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function setChangeProperty(issueKey, value) {
  await jira(false, route`/rest/api/3/issue/${issueKey}/properties/${CHANGE_PROPERTY}`, {
    method: 'PUT', body: JSON.stringify(value),
  });
}

export async function getIssue(issueKey, fields = 'summary,status,project,issuetype,assignee') {
  return jira(true, route`/rest/api/3/issue/${issueKey}?fields=${fields}`);
}

export async function getMyself() {
  return jira(true, route`/rest/api/3/myself`);
}

const adfDoc = (paragraphs) => ({
  type: 'doc', version: 1,
  content: paragraphs.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});

async function subtaskTypeFor(projectId) {
  const res = await jira(true, route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?maxResults=100`);
  const types = res?.issueTypes ?? res?.values ?? [];
  return types.find((t) => t.subtask) ?? null;
}

async function taskTypeFor(projectId) {
  const res = await jira(true, route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?maxResults=100`);
  const types = (res?.issueTypes ?? res?.values ?? []).filter((t) => !t.subtask);
  return types.find((t) => /^task$/i.test(t.name)) ?? types[0] ?? null;
}

// Creates one review task per engine task: a sub-task when the project has one, otherwise a linked task.
export async function createReviewTasks(parentKey, tasks, assignees) {
  const parent = await getIssue(parentKey);
  const projectId = parent.fields.project.id;
  const sub = await subtaskTypeFor(projectId);
  const fallback = sub ? null : await taskTypeFor(projectId);
  if (!sub && !fallback) throw new Error('No issue type is available to create review tasks in this project.');
  const created = [];
  for (const t of tasks) {
    const fields = {
      project: { id: projectId },
      summary: t.summary.slice(0, 250),
      issuetype: { id: (sub ?? fallback).id },
      description: adfDoc([t.detail, `Created by AllergenTrace from ${parentKey}.`]),
      labels: ['allergentrace'],
    };
    if (sub) fields.parent = { key: parentKey };
    const owner = assignees?.[t.role];
    if (owner) fields.assignee = { accountId: owner };
    let res;
    try {
      res = await jira(true, route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
    } catch (e) {
      // Some projects do not allow assignment or labels; retry with the minimum.
      delete fields.assignee;
      delete fields.labels;
      res = await jira(true, route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
    }
    if (!sub) {
      await jira(true, route`/rest/api/3/issueLink`, {
        method: 'POST',
        body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: res.key }, outwardIssue: { key: parentKey } }),
      }).catch(() => {});
    }
    created.push({ taskKey: t.key, issueKey: res.key, summary: t.summary, role: t.role });
  }
  return created;
}

export async function taskStatuses(issueKeys) {
  const out = {};
  for (const key of issueKeys) {
    try {
      const issue = await jira(true, route`/rest/api/3/issue/${key}?fields=status,assignee`);
      out[key] = {
        status: issue.fields.status?.name ?? '',
        category: issue.fields.status?.statusCategory?.key ?? 'new',
        assignee: issue.fields.assignee?.displayName ?? null,
      };
    } catch (e) {
      out[key] = { status: 'Not found', category: 'missing', assignee: null };
    }
  }
  return out;
}

export async function addComment(issueKey, paragraphs) {
  await jira(true, route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST', body: JSON.stringify({ body: adfDoc(paragraphs) }),
  });
}

// Moves the change issue to a done-category status if the workflow allows it. Best effort.
export async function transitionToDone(issueKey) {
  const res = await jira(true, route`/rest/api/3/issue/${issueKey}/transitions`);
  const t = (res?.transitions ?? []).find((x) => x.to?.statusCategory?.key === 'done');
  if (!t) return null;
  await jira(true, route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST', body: JSON.stringify({ transition: { id: t.id } }),
  });
  return t.to?.name ?? t.name;
}

async function projectByKey(key) {
  return jira(true, route`/rest/api/3/project/${key}`);
}

// Create a top-level work item (Task, or the first non-subtask type) for a change request.
export async function createChangeIssue(projectKey, summary, paragraphs) {
  const project = await projectByKey(projectKey);
  const type = await taskTypeFor(project.id);
  if (!type) throw new Error('No issue type available');
  return jira(true, route`/rest/api/3/issue`, {
    method: 'POST',
    body: JSON.stringify({ fields: { project: { id: project.id }, issuetype: { id: type.id }, summary, description: adfDoc(paragraphs), labels: ['allergentrace'] } }),
  });
}
