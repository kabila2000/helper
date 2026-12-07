const text = (v) => (typeof v === 'string' ? v.trim() : '');

const SCORE_MIN = 1;
const SCORE_MAX = 5;
export const DEFAULT_SCORE = 3;

/** Clamps a user-entered score into the 1-5 range. */
export function clampScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_SCORE;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(n)));
}

/** Scoring value for ranking: unfilled cells count as 0, never as a free mid-score. */
export function scoreValue(value) {
  if (value === undefined || value === null || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(n)));
}

/** A fresh weighted-matrix with editable placeholders. */
export function defaultMatrix() {
  return {
    options: [
      { id: 'opt_a', label: 'Option A' },
      { id: 'opt_b', label: 'Option B' },
    ],
    criteria: [
      { id: 'crit_cost', label: 'Cost', weight: 3 },
      { id: 'crit_fit', label: 'Fit with my goal', weight: 3 },
      { id: 'crit_effort', label: 'Effort to start', weight: 2 },
    ],
    scores: { opt_a: {}, opt_b: {} },
  };
}

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

/**
 * Ranks options by weighted score (1-5 per criterion).
 * Returns rows sorted best-first: { optionId, label, raw, pct, rank }.
 */
export function rankMatrix(matrix) {
  const { options = [], criteria = [], scores = {} } = matrix || {};
  const rows = options.map((o) => {
    let raw = 0;
    let max = 0;
    for (const c of criteria) {
      const weight = Number(c.weight) || 0;
      const score = scoreValue(scores?.[o.id]?.[c.id]);
      raw += weight * score;
      max += weight * SCORE_MAX;
    }
    return {
      optionId: o.id,
      label: o.label,
      raw,
      pct: max > 0 ? Math.round((raw / max) * 1000) / 10 : 0,
      rank: 0,
    };
  });

  rows.sort((a, b) => b.raw - a.raw || String(a.label).localeCompare(String(b.label)));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });
  return rows;
}

/**
 * Robustness check: for each criterion, assume the current winner scores
 * 1 and the runner-up scores 5 on it. Reports whether the winner survives.
 */
export function sensitivity(matrix) {
  const base = rankMatrix(matrix);
  if (base.length < 2) return [];
  const winner = base[0].optionId;
  const runnerUp = base[1].optionId;
  const criteria = matrix?.criteria || [];

  return criteria.map((c) => {
    const scores = deepCopy(matrix?.scores) || {};
    scores[winner] = { ...(scores[winner] || {}), [c.id]: SCORE_MIN };
    scores[runnerUp] = { ...(scores[runnerUp] || {}), [c.id]: SCORE_MAX };
    const ranked = rankMatrix({ ...matrix, scores });
    return {
      criterionId: c.id,
      label: c.label,
      winnerHolds: ranked[0]?.optionId === winner,
    };
  });
}

/** True when the gut feeling disagrees with the matrix winner. */
export function gutMismatch(gutChoice, matrix) {
  const ranked = rankMatrix(matrix);
  if (!ranked.length || !text(gutChoice)) return false;
  const gut = text(gutChoice).toLowerCase();
  const winner = String(ranked[0].label).toLowerCase();
  return !(winner === gut || winner.includes(gut) || gut.includes(winner));
}

export const decisionFramework = {
  id: 'decision',
  label: 'Decision',
  emoji: '⚖️',
  tagline: 'Make a weighted decision you can defend later',
  steps: [
    {
      id: 'frame',
      title: 'What decision are you facing?',
      type: 'textarea',
      prompt: 'State it as a choice between concrete options.',
      hint: '“Should I quit?” is hard to score. “Stay in this role for another year, or move to the startup” is scoreable.',
      placeholder: 'Stay at the current job, or take the offer with a smaller salary but real ownership…',
    },
    {
      id: 'deadline',
      title: 'When must you decide?',
      type: 'choice',
      options: ['Today', 'This week', 'No rush'],
      hint: 'Short deadlines favour reversible choices — you can always change a one-way door later.',
    },
    {
      id: 'stakes',
      title: 'What would you most regret getting wrong?',
      type: 'textarea',
      prompt: 'Name the thing you would still be thinking about in a year.',
      hint: 'Regret is a better compass than optimism when the options look similar on paper.',
      placeholder: 'Regretting that I never tried building something of my own…',
    },
    {
      id: 'gut',
      title: 'Which option are you drawn to right now?',
      type: 'textarea',
      prompt: 'Write the option name and one sentence of why.',
      hint: 'We compare this against the weighted matrix at the end — a mismatch is information, not failure.',
      placeholder: 'The startup — because the problem itself excites me.',
    },
    {
      id: 'musts',
      title: 'Deal-breakers (optional)',
      type: 'list',
      prompt: 'Anything that disqualifies an option instantly.',
      hint: 'One per line. Anything failing a deal-breaker does not belong in the matrix at all.',
      placeholder: 'Must keep health insurance\nMust not require relocation this year',
    },
  ],

  insights(answers = {}, ctx = {}) {
    const out = [];
    const frame = text(answers.frame);
    const deadline = text(answers.deadline);
    const stakes = text(answers.stakes);
    const musts = (answers.musts || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!frame) {
      out.push({ tone: 'warn', text: 'Frame the decision as a choice between real options before scoring anything.' });
    } else {
      out.push({ tone: 'good', text: 'Decision framed — now let the matrix do the arguing so you do not have to.' });
    }

    if (deadline === 'Today') {
      out.push({ tone: 'info', text: 'Deadline is today: prefer the reversible option, and skip criteria you cannot assess honestly.' });
    } else if (deadline === 'No rush') {
      out.push({ tone: 'info', text: 'No rush is a trap of its own — set a date, or this decision will occupy your head for weeks.' });
    }

    if (!stakes) {
      out.push({ tone: 'warn', text: 'Without named stakes, every option scores about the same.' });
    }

    if (musts.length) {
      out.push({ tone: 'good', text: `${musts.length} deal-breaker${musts.length > 1 ? 's' : ''} set — filter options against these before trusting any score.` });
    }

    const ranked = rankMatrix(ctx.matrix);
    if (ctx.matrix && ranked.length >= 2 && text(answers.gut)) {
      const winner = ranked[0];
      if (!gutMismatch(answers.gut, ctx.matrix)) {
        out.push({ tone: 'good', text: `Gut and math agree: ${winner.label} leads at ${winner.pct}%. Proceed.` });
      } else {
        out.push({
          tone: 'warn',
          text: `Gut says one thing, the matrix says ${winner.label} (${winner.pct}%). Score the criteria you fudged — then trust the gap, not the tie.`,
        });
      }
    }

    const fragile = sensitivity(ctx.matrix).filter((s) => !s.winnerHolds);
    if (fragile.length && ranked.length >= 2) {
      out.push({
        tone: 'info',
        text: `The result flips if you are wrong about: ${fragile.map((f) => f.label).join(', ')}. Double-check those scores first.`,
      });
    } else if (ctx.matrix && ranked.length >= 2) {
      out.push({ tone: 'good', text: 'The winner holds even under worst-case scoring on every single criterion — that is a robust result.' });
    }

    return out;
  },

  plan(answers = {}, ctx = {}) {
    const ranked = rankMatrix(ctx.matrix);
    const leader = ranked[0];
    const items = [];

    items.push({
      text: leader
        ? `Sanity-check the winner: confirm ${leader.label} (${leader.pct}%) against your deal-breakers.`
        : 'Fill in the matrix: at least two options and three criteria.',
      when: 'Today',
    });

    items.push({
      text: text(answers.stakes)
        ? `Write down the regret you named: “${text(answers.stakes).slice(0, 120)}”`
        : 'Write the one thing you would regret most getting wrong.',
      when: 'Before deciding',
    });

    items.push({
      text: 'Make the call, then write one sentence explaining it — that is your future self’s receipt.',
      when: text(answers.deadline) === 'No rush' ? 'Set a date' : text(answers.deadline) || 'This week',
    });

    return items;
  },
};
