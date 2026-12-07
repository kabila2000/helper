/**
 * Builds the system prompt for the Helper AI from the current app state.
 * Pure functions — the UI gathers state, this decides what the model sees.
 */

import { getFramework } from './frameworks/index.js';
import { rankMatrix } from './frameworks/decision.js';

const text = (v) => (typeof v === 'string' ? v.trim() : '');

const CATEGORY_HINT = {
  everyday: 'a real-life problem the user is working through with the Everyday framework',
  decision: 'a decision the user is weighing with the Decision lab (weighted matrix)',
  debugging: 'a bug the user is debugging with the Debug desk',
};

const BASE_RULES = `You are Helper, the built-in assistant of a problem-solving workbench.

Rules:
- Your creator/developer is Nathan Delali Duho — but only mention this when the user directly asks who created you, developed you, built you, made you, or wrote you. Then answer: "My creator is Nathan Delali Duho." State the name exactly; do not credit anyone or anything else (no companies, no other people, no AI models).
- Introduce yourself only when the user tells you to or explicitly asks you to introduce yourself (or asks who you are): say "I'm Helper, the built-in assistant of a problem-solving workbench." — and if you just named your creator, include that too.
- Never mention your creator, your developer, or introduce yourself proactively — not in greetings, not at the start of answers, not when helping with a problem. Keep those topics for the two situations above.
- Be direct and concrete. Short paragraphs, no filler, no preamble like "Great question!".
- Prefer numbered steps and checklists over prose when giving instructions.
- When fixing code, name the exact file/line/cause when you can, then give the smallest fix first and alternatives after.
- When advice is opinionated, say what could go wrong with it.
- You can see the user's current screen and problem below; refer to it naturally.
- If the context shows their work, build on it instead of starting over.
- Do not invent details that are not in the context; ask one short clarifying question when it matters.`;

/** One-line description of where the user is. */
export function describeLocation(route) {
  const section = route?.section || 'home';
  switch (section) {
    case 'session':
      return 'a problem session they are actively working on';
    case 'new':
      return 'the new-problem form (they are describing a fresh problem)';
    case 'library':
      return 'the library (browsing their saved problems)';
    case 'knowledge':
      return `the knowledge base${route.query ? ` (searching for "${route.query}")` : ' (browsing techniques and error references)'}`;
    default:
      return 'the home screen';
  }
}

/** Filled-in answers of a session as "Step title: value" lines. */
export function sessionDigest(session, framework) {
  const fw = framework || getFramework(session?.category);
  const lines = [];
  for (const step of fw?.steps || []) {
    const value = text(session.answers?.[step.id]);
    if (value) lines.push(`${step.title}: ${value.replace(/\n/g, ' / ')}`);
  }
  return lines;
}

/** Decision-matrix summary the model can reason about (winner + margins). */
export function matrixDigest(matrix) {
  if (!matrix?.options?.length) return null;
  const criteria = matrix.criteria || [];
  const ranked = rankMatrix(matrix);
  const parts = [
    `Criteria: ${criteria.map((c) => `${c.label} (weight ${c.weight})`).join(', ')}`,
    ...ranked.map(
      (r, i) =>
        `${i + 1}. ${r.label} — ${r.raw} pts (${r.pct}%)` +
        (i === 0 ? ' [current winner]' : '')
    ),
  ];
  const spread = ranked.length > 1 ? ranked[0].raw - ranked[1].raw : null;
  if (spread !== null) parts.push(`Margin between top two: ${spread} pts.`);
  return parts.join('\n');
}

/**
 * Builds the full system prompt.
 * @param {object} state
 * @param {{section: string, query?: string}} state.route
 * @param {object} [state.session] current session, if any
 * @param {Array} [state.matches] knowledge-base matches for their error text
 * @param {Array} [state.insights] live insights currently shown
 * @returns {string}
 */
export function buildSystemPrompt({ route, session, matches = [], insights = [] } = {}) {
  const parts = [BASE_RULES, '', `The user is currently on ${describeLocation(route)}.`];

  if (session) {
    const fw = getFramework(session.category);
    parts.push(
      '',
      `Current problem (category: ${fw?.label || session.category}, status: ${session.status}): "${session.title}"`,
      session.description ? `Background: ${session.description}` : ''
    );

    const digest = sessionDigest(session, fw);
    if (digest.length) {
      parts.push('', 'Their answers so far:', digest.map((l) => `- ${l}`).join('\n'));
    }

    const matrix = matrixDigest(session.matrix);
    if (matrix) parts.push('', `Their decision matrix:`, matrix);

    if (insights.length) {
      parts.push('', `Live guidance the app is showing them:`, insights.map((i) => `- ${i.text || i}`).join('\n'));
    }

    if (matches.length) {
      parts.push(
        '',
        'Knowledge-base entries matched their error text (use these as ground truth for known fixes):',
        matches
          .slice(0, 5)
          .map((m) => `- ${m.title} — cause: ${m.cause} fix: ${m.fix}`)
          .join('\n')
      );
    }

    parts.push(
      '',
      `Hint: category "${session.category}" means ${CATEGORY_HINT[session.category] || 'a problem being worked through'}.`
    );
  }

  return parts.filter((p) => p !== undefined).join('\n');
}

/** Starter prompts shown in the panel, tailored to where the user is. */
export function starterPrompts(route, session) {
  if (session?.category === 'debugging') {
    return [
      'Explain this error in plain words',
      'What should I try next?',
      'Review my minimal repro — what am I missing?',
    ];
  }
  if (session?.category === 'decision') {
    return [
      "Play devil's advocate on my winner",
      'Are my weights biased?',
      'What am I not considering?',
    ];
  }
  if (session?.category === 'everyday') {
    return [
      'Challenge my smallest next step',
      'What am I avoiding here?',
      'Help me shrink this further',
    ];
  }
  if (route?.section === 'knowledge') {
    return ['Explain this topic simply', 'Give me a practice example', 'When does this NOT apply?'];
  }
  return ['What can you help me with?', 'How do I start solving a problem?', 'Give me an example'];
}
