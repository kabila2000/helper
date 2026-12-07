import { DOMAIN_LABELS } from './knowledge/index.js';
import { rankMatrix } from './frameworks/decision.js';

const text = (v) => (typeof v === 'string' ? v.trim() : '');

const fmtDate = (ts) =>
  new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function cell(v) {
  return String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** Renders a session as a self-contained Markdown document. */
export function sessionToMarkdown(session, framework) {
  const lines = [];
  lines.push(`# ${session.title || 'Untitled problem'}`);
  lines.push('');
  lines.push(
    `**Category:** ${framework?.label || session.category} · **Status:** ${session.status} · **Updated:** ${fmtDate(session.updatedAt)}`
  );

  if (session.description) {
    lines.push('');
    lines.push(session.description);
  }

  const answers = session.answers || {};
  const steps = framework?.steps || [];
  const answered = steps.filter((s) => text(answers[s.id]));

  if (answered.length) {
    lines.push('');
    lines.push('## Problem breakdown');
    for (const step of answered) {
      lines.push('');
      lines.push(`### ${step.title}`);
      lines.push('');
      lines.push(text(answers[step.id]));
    }
  }

  if (framework?.insights) {
    const insights = framework.insights(answers, { session, matrix: session.matrix });
    if (insights.length) {
      lines.push('');
      lines.push('## Insights');
      lines.push('');
      for (const i of insights) lines.push(`- ${i.text}`);
    }
  }

  if (session.matrix?.options?.length) {
    const criteria = session.matrix.criteria || [];
    const ranked = rankMatrix(session.matrix);

    lines.push('');
    lines.push('## Decision matrix');
    lines.push('');
    const header = ['Option', ...criteria.map((c) => `${c.label} (w${c.weight})`), 'Score', '%'];
    lines.push(`| ${header.map(cell).join(' | ')} |`);
    lines.push(`| ${header.map(() => '---').join(' | ')} |`);

    for (const row of ranked) {
      const scores = session.matrix.scores?.[row.optionId] || {};
      const cells = criteria.map((c) => scores[c.id] ?? '-');
      lines.push(`| ${cell(row.label)} | ${cells.map(cell).join(' | ')} | ${row.raw} | ${row.pct}% |`);
    }

    lines.push('');
    lines.push(`**Winner:** ${ranked[0]?.label || '-'}`);
  }

  if (framework?.plan) {
    const plan = framework.plan(answers, { session, matrix: session.matrix });
    if (plan.length) {
      lines.push('');
      lines.push('## Action plan');
      lines.push('');
      for (const item of plan) lines.push(`- [ ] **${item.when}** — ${item.text}`);
    }
  }

  lines.push('');
  lines.push(`_Exported from Helper · ${DOMAIN_LABELS[session.category] || session.category}_`);
  lines.push('');
  return lines.join('\n');
}

/** Builds a filename-safe slug from a session title. */
export function slugify(title) {
  const base = String(title || 'problem')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'problem';
}
