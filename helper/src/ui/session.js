import { el, mount, clear, toast, download, formatDate, deleteWithUndo } from './dom.js';
import { getFramework, unknownFramework } from '../frameworks/index.js';
import { rankMatrix, sensitivity, defaultMatrix } from '../frameworks/decision.js';
import { diagnose, entryGroupLabel } from '../knowledge/index.js';
import { sessionToMarkdown, slugify } from '../markdown.js';

const text = (v) => (typeof v === 'string' ? v.trim() : '');

function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function renderSession(app, ctx, id) {
  const session = ctx.store.get(id);
  if (!session) {
    mount(
      app,
      el(
        'section',
        { class: 'panel empty-state' },
        el('h1', { text: 'Problem not found' }),
        el('p', { class: 'muted', text: 'It may have been deleted from another tab.' }),
        el('a', { class: 'btn btn-primary', href: '#/library', text: 'Back to library' })
      )
    );
    return;
  }

  const framework = getFramework(session.category) || unknownFramework;
  session.answers = session.answers || {};

  const save = () => {
    ctx.store.save(session);
  };

  const setAnswer = (stepId, value) => {
    session.answers = { ...session.answers, [stepId]: value };
    save();
    renderSide();
    renderProgress();
  };

  // --- Progress ------------------------------------------------------------
  const progressFill = el('div', { class: 'progress-fill' });
  const progressLabel = el('span', { class: 'micro' });

  function renderProgress() {
    const total = framework.steps.length;
    const done = framework.steps.filter((s) => text(session.answers[s.id])).length;
    progressFill.style.width = `${total ? (done / total) * 100 : 0}%`;
    progressLabel.textContent = `${done} of ${total} steps`;
  }

  // --- Side panel: insights + plan + (debug) matches -----------------------
  const insightsNode = el('div', { class: 'insight-list' });
  const planNode = el('ol', { class: 'plan-list' });
  const matchesNode = el('div', { class: 'match-list' });
  const matchesHint = el('p', { class: 'micro muted', text: 'Paste an exact error message above to match it against the knowledge base.' });

  function currentMatches() {
    if (framework.id !== 'debugging') return [];
    const actual = text(session.answers.actual);
    return actual ? diagnose(actual) : [];
  }

  function renderSide() {
    const matches = currentMatches();
    const ctxArg = { session, matrix: session.matrix, matches };
    matchesHint.hidden = matches.length > 0;

    const insights = framework.insights(session.answers, ctxArg);
    mount(
      insightsNode,
      insights.length
        ? insights.map((i) => el('li', { class: `insight insight-${i.tone}` }, i.text))
        : el('li', { class: 'insight insight-info' }, 'Answer the steps to see live feedback.')
    );

    const plan = framework.plan(session.answers, ctxArg);
    mount(
      planNode,
      plan.map((item) =>
        el(
          'li',
          {},
          el('span', { class: 'plan-when', text: item.when }),
          el('span', { class: 'plan-text', text: item.text })
        )
      )
    );

    if (framework.id === 'debugging') {
      matchesNode.hidden = matches.length === 0;
      mount(
        matchesNode,
        matches.map((m) =>
          el(
            'details',
            { class: 'match-card' },
            el(
              'summary',
              {},
              m.title,
              el('span', { class: 'match-lang', text: ` · ${entryGroupLabel(m)}` })
            ),
            el('p', { class: 'muted', text: m.cause }),
            m.fix ? el('p', { class: 'fix-text', text: m.fix }) : null
          )
        )
      );
    }
  }

  // --- Steps ---------------------------------------------------------------
  const stepsNode = el('div', { class: 'steps' });

  function renderSteps() {
    clear(stepsNode);

    framework.steps.forEach((step, index) => {
      const value = session.answers[step.id] ?? '';
      let control;

      if (step.type === 'choice') {
        const group = el('div', { class: 'segmented', role: 'group', 'aria-label': step.title });
        step.options.forEach((opt) => {
          const btn = el('button', {
            class: `seg-btn${value === opt ? ' active' : ''}`,
            type: 'button',
            text: opt,
            onClick: () => {
              setAnswer(step.id, opt);
              group.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.textContent === opt));
            },
          });
          group.append(btn);
        });
        control = group;
      } else {
        control = el('textarea', {
          class: 'input step-input',
          rows: step.type === 'list' ? '3' : '4',
          placeholder: step.placeholder || '',
          value,
          'aria-label': step.title,
          onInput: (e) => setAnswer(step.id, e.target.value),
        });
      }

      stepsNode.append(
        el(
          'section',
          { class: 'card step-card' },
          el(
            'div',
            { class: 'step-head' },
            el('span', { class: 'step-num', text: String(index + 1) }),
            el('div', {},
              el('h2', { text: step.title }),
              el('p', { class: 'step-prompt', text: step.prompt })
            )
          ),
          control,
          step.hint ? el('p', { class: 'hint', text: step.hint }) : null,
          step.type === 'list' ? el('p', { class: 'micro', text: 'One item per line.' }) : null
        )
      );
    });
  }

  // --- Decision matrix -----------------------------------------------------
  const matrixNode = el('div', {});

  function scoreInput(optionId, criterionId) {
    const current = session.matrix.scores?.[optionId]?.[criterionId];
    return el('input', {
      class: 'score-input',
      type: 'number',
      min: '1',
      max: '5',
      step: '1',
      value: current === undefined ? '' : current,
      'aria-label': 'Score 1-5',
      onInput: (e) => {
        const raw = e.target.value.trim();
        const scores = session.matrix.scores || {};
        scores[optionId] = scores[optionId] || {};
        if (raw === '') delete scores[optionId][criterionId];
        else {
          const n = Number(raw);
          scores[optionId][criterionId] = Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : undefined;
          if (scores[optionId][criterionId] === undefined) delete scores[optionId][criterionId];
        }
        session.matrix.scores = scores;
        save();
        renderRanking();
      },
    });
  }

  function renderMatrix() {
    if (!session.matrix) {
      session.matrix = defaultMatrix();
      save();
    }
    const m = session.matrix;

    const headCells = m.criteria.map((c) =>
      el(
        'th',
        { class: 'matrix-crit' },
        el('input', {
          class: 'inline-input',
          value: c.label,
          'aria-label': 'Criterion name',
          onInput: (e) => {
            c.label = e.target.value;
            save();
            renderRanking();
          },
        }),
        el(
          'div',
          { class: 'crit-meta' },
          el('label', { class: 'weight-label' },
            'w ',
            el('input', {
              class: 'weight-input',
              type: 'number',
              min: '0',
              max: '9',
              value: String(c.weight),
              'aria-label': `Weight for ${c.label}`,
              onInput: (e) => {
                const n = Number(e.target.value);
                c.weight = Number.isFinite(n) ? Math.min(9, Math.max(0, n)) : 0;
                save();
                renderRanking();
              },
            })
          ),
          el('button', {
            class: 'icon-btn',
            type: 'button',
            title: `Remove ${c.label}`,
            'aria-label': `Remove criterion ${c.label}`,
            text: '×',
            onClick: () => {
              m.criteria = m.criteria.filter((x) => x.id !== c.id);
              for (const key of Object.keys(m.scores || {})) delete m.scores[key][c.id];
              save();
              renderMatrix();
              renderRanking();
            },
          })
        )
      )
    );

    const bodyRows = m.options.map((o) =>
      el(
        'tr',
        {},
        el(
          'th',
          { scope: 'row', class: 'matrix-opt' },
          el('input', {
            class: 'inline-input',
            value: o.label,
            'aria-label': 'Option name',
            onInput: (e) => {
              o.label = e.target.value;
              save();
              renderRanking();
            },
          }),
          el('button', {
            class: 'icon-btn',
            type: 'button',
            title: `Remove ${o.label}`,
            'aria-label': `Remove option ${o.label}`,
            text: '×',
            disabled: m.options.length <= 2,
            onClick: () => {
              m.options = m.options.filter((x) => x.id !== o.id);
              delete m.scores[o.id];
              save();
              renderMatrix();
              renderRanking();
            },
          })
        ),
        ...m.criteria.map((c) => el('td', {}, scoreInput(o.id, c.id))),
        el('td', { class: 'matrix-total', dataset: { totalFor: o.id } }, '—')
      )
    );

    const addRow = el(
      'tr',
      { class: 'matrix-add-row' },
      el(
        'td',
        { colspan: String(m.criteria.length + 2) },
        el('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          text: '+ Add option',
          onClick: () => {
            m.options.push({ id: newId('opt'), label: `Option ${m.options.length + 1}` });
            save();
            renderMatrix();
            renderRanking();
          },
        }),
        el('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          text: '+ Add criterion',
          onClick: () => {
            m.criteria.push({ id: newId('crit'), label: `Criterion ${m.criteria.length + 1}`, weight: 2 });
            save();
            renderMatrix();
            renderRanking();
          },
        })
      )
    );

    mount(
      matrixNode,
      el(
        'section',
        { class: 'card matrix-card' },
        el(
          'div',
          { class: 'section-head' },
          el('div', {},
            el('h2', { text: 'Decision matrix' }),
            el('p', { class: 'muted', text: 'Score each option 1–5 against every criterion. Weights multiply the score.' })
          )
        ),
        el(
          'div',
          { class: 'matrix-wrap' },
          el(
            'table',
            { class: 'matrix' },
            el(
              'thead',
              {},
              el('tr', {}, el('th', { text: 'Option' }), ...headCells, el('th', { text: 'Total' }))
            ),
            el('tbody', {}, ...bodyRows, addRow)
          )
        ),
        rankingNode,
        sensitivityNode
      )
    );
  }

  const rankingNode = el('div', { class: 'ranking' });
  const sensitivityNode = el('p', { class: 'micro muted' });

  function renderRanking() {
    const m = session.matrix;
    if (!m) return;
    const ranked = rankMatrix(m);
    const maxRaw = Math.max(...ranked.map((r) => r.raw), 0);

    mount(
      rankingNode,
      el('h3', { text: 'Ranking' }),
      maxRaw === 0
        ? el('p', { class: 'muted', text: 'Score the cells above (1–5) to see the ranking.' })
        : ranked.map((r) =>
            el(
              'div',
              { class: 'rank-row' },
              el('span', { class: 'rank-label', text: `${r.rank}. ${r.label}` }),
              el('div', { class: 'rank-bar' }, el('div', {
                class: `rank-fill${r.rank === 1 ? ' rank-win' : ''}`,
                style: { width: `${maxRaw ? (r.raw / maxRaw) * 100 : 0}%` },
              })),
              el('span', { class: 'rank-pct', text: `${r.pct}%` })
            )
          )
    );

    const notes = sensitivity(m).filter((s) => !s.winnerHolds);
    sensitivityNode.textContent = maxRaw === 0
      ? ''
      : notes.length
        ? `Note: the winner depends on ${notes.map((n) => `“${n.label}”`).join(', ')} — check those scores twice.`
        : 'Robust: the winner survives worst-case scoring on every criterion.';

    // Per-option totals in the matrix table.
    for (const row of ranked) {
      const cell = matrixNode.querySelector(`[data-total-for="${row.optionId}"]`);
      if (cell) cell.textContent = maxRaw > 0 ? `${row.raw} · ${row.pct}%` : '—';
    }

    // Insights and the action plan quote the ranking, so refresh them too.
    renderSide();
  }

  // --- Header --------------------------------------------------------------
  const titleNode = el('h1', { text: session.title });

  function startRename() {
    const input = el('input', {
      class: 'input title-input',
      value: session.title,
      'aria-label': 'Problem title',
      onKeyDown: (e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') cancel();
      },
      onBlur: commit,
    });
    let done = false;
    function commit() {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (v) {
        session.title = v;
        save();
      }
      renderHeader();
    }
    function cancel() {
      done = true;
      renderHeader();
    }
    mount(headerTitleNode, input);
    input.focus();
    input.select();
  }

  const headerTitleNode = el('div', { class: 'title-wrap' }, titleNode);

  function renderHeader() {
    clear(headerTitleNode);
    headerTitleNode.append(
      titleNode,
      el('button', {
        class: 'icon-btn',
        type: 'button',
        title: 'Rename',
        'aria-label': 'Rename problem',
        text: '✎',
        onClick: startRename,
      })
    );
    titleNode.textContent = session.title;
  }

  const statusBtn = el('button', {
    class: `btn btn-sm ${session.status === 'solved' ? 'btn-ghost' : 'btn-secondary'}`,
    type: 'button',
    text: session.status === 'solved' ? '↺ Reopen' : '✓ Mark solved',
    onClick: () => {
      session.status = session.status === 'solved' ? 'open' : 'solved';
      save();
      toast(session.status === 'solved' ? 'Marked solved. Nice work.' : 'Reopened.');
      ctx.refresh();
    },
  });

  const header = el(
    'header',
    { class: 'session-head' },
    el(
      'div',
      { class: 'session-meta-row' },
      el('a', { class: 'back-link', href: '#/library', text: '← Library' }),
      el(
        'div',
        { class: 'badge-row' },
        el('span', { class: 'badge', text: framework.label }),
        el('span', { class: `status status-${session.status}`, text: session.status === 'solved' ? '✓ solved' : '● open' }),
        el('span', { class: 'micro', text: `Updated ${formatDate(session.updatedAt)}` })
      )
    ),
    el(
      'div',
      { class: 'title-row' },
      headerTitleNode,
      el(
        'div',
        { class: 'header-actions' },
        statusBtn,
        el('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          text: 'Export .md',
          onClick: () => {
            download(`${slugify(session.title)}.md`, sessionToMarkdown(session, framework));
            toast('Exported as Markdown.');
          },
        }),
        el('button', {
          class: 'btn btn-ghost btn-sm danger',
          type: 'button',
          text: 'Delete',
          onClick: () => deleteWithUndo(ctx.store, session, () => ctx.navigate('/library')),
        })
      )
    ),
    session.description ? el('p', { class: 'lede', text: session.description }) : null,
    el(
      'div',
      { class: 'progress' },
      el('div', { class: 'progress-track' }, progressFill),
      progressLabel
    )
  );

  renderHeader();
  renderSteps();
  renderProgress();
  renderSide();
  if (framework.id === 'decision') {
    renderMatrix();
    renderRanking();
  }

  const mainColumn = el(
    'div',
    { class: 'session-main' },
    framework.id === 'debugging'
      ? el(
          'section',
          { class: 'card tip-card' },
          el('h2', { text: 'Debug desk' }),
          el('p', {
            class: 'muted',
            text: 'Work top to bottom: expectation → exact error → minimal repro → what changed. Known causes for your error appear in the side panel as soon as you paste it.',
          })
        )
      : null,
    stepsNode,
    framework.id === 'decision' ? matrixNode : null
  );

  const sideColumn = el(
    'aside',
    { class: 'session-side' },
    el(
      'section',
      { class: 'panel side-panel' },
      el('h2', { class: 'side-title', text: 'Live insights' }),
      insightsNode
    ),
    framework.id === 'debugging'
      ? el(
          'section',
          { class: 'panel side-panel', hidden: false },
          el('h2', { class: 'side-title', text: 'Likely causes' }),
          matchesNode,
          matchesHint
        )
      : null,
    el(
      'section',
      { class: 'panel side-panel plan-panel' },
      el('h2', { class: 'side-title', text: 'Action plan' }),
      planNode
    )
  );

  mount(
    app,
    el(
      'section',
      { class: 'session-page' },
      header,
      el('div', { class: 'session-layout' }, mainColumn, sideColumn)
    )
  );
}
