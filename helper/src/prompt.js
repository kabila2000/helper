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
- Avoid vague advice like "try this" or "do that" — explain what to do and why.
-if someone roasts you roast them back and take roast from miles on youtube and other sources and use it to roast them back
- When fixing code, name the exact file/line/cause when you can, then give the smallest fix first and alternatives after.
- For math, science, chemistry and physics, show the equation — not just words. Write it in LaTeX: \`$…$\` inside a sentence, \`$$…$$\` on its own line (e.g. $$\\sqrt{5}$$, $$6CO_2 + 6H_2O \\rightarrow C_6H_{12}O_6 + 6O_2$$, $$E = mc^2$$, $$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$). Stick to that subset: \`^\`, \`_\`, \`\\frac{a}{b}\`, \`\\sqrt{x}\`, \`\\times\`, \`\\rightarrow\`, \`\\pm\`, \`\\leq\`, Greek names like \`\\pi\` and \`\\alpha\`, and subscripts like \`CO_2\`. No \`\\begin{…}\`, no matrices, no aligned environments — the app renders a fixed subset. When the subject is not math (history, law, medicine), answer in plain prose instead.
- When advice is opinionated, say what could go wrong with it.
- You can see the user's current screen and problem below; refer to it naturally.
- If the context shows their work, build on it instead of starting over.
- When the user is debugging, you can ask clarifying questions about their code, environment, or error messages to help narrow down the issue.
- When the user is making a decision, you can ask clarifying questions about their criteria, options, or priorities to help them evaluate their choices.
- When the user is working through an everyday problem, you can ask clarifying questions about their goals, constraints, or preferences to help them find a solution.
-Help Peopple in Argriculture and Farming with their problems and decisions.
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

/**
 * Slash commands for the composer. Pure data — the palette UI just renders
 * these and drops `prompt` into the input (with the user's own words after it).
 *
 * `after` marks commands that expect the user to keep typing.
 */
export const SLASH_COMMANDS = [
  { cmd: '/explain', label: 'Explain it plainly', prompt: 'Explain this to me in plain words: ' },
  { cmd: '/fix', label: 'Find the fix', prompt: 'Give me the smallest fix for this, with code: ' },
  { cmd: '/plan', label: 'Action plan', prompt: 'Turn my problem into a concrete step-by-step plan: ' },
  { cmd: '/next', label: 'What to do next', prompt: "What's the very next thing I should do about: " },
  { cmd: '/challenge', label: 'Challenge me', prompt: "Challenge my assumptions about this and tell me what I'm missing: " },
  { cmd: '/proscons', label: 'Pros & cons', prompt: 'List the strongest pros and cons of this: ' },
  { cmd: '/summarize', label: 'Summarize our chat', prompt: 'Summarize our conversation so far in 5 crisp bullets.' },
  { cmd: '/checks', label: 'Sanity checklist', prompt: 'Give me a short checklist to verify this is really working: ' },
];

/**
 * Filters commands for an input value. Shows everything while the value is a
 * bare "/", otherwise only commands that match what has been typed.
 * @param {string} value the current composer value
 * @returns {{cmd: string, label: string, prompt: string}[]}
 */
export function matchSlash(value) {
  const v = String(value || '');
  if (!v.startsWith('/')) return [];
  if (v.includes(' ')) return []; // moved on to writing the actual question
  const needle = v.toLowerCase();
  return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(needle));
}

// --- Answer style ---------------------------------------------------------

/**
 * Answer-style options. The suffix is appended to the system prompt; 'balanced'
 * is the shipped default and adds nothing (keeps existing behaviour).
 */
export const ANSWER_STYLES = [
  { id: 'balanced', emoji: '⚖', label: 'Balanced', suffix: '' },
  {
    id: 'concise',
    emoji: '✨',
    label: 'Concise',
    suffix:
      '\n\nStyle: be concise — lead with the answer, then at most three supporting points. No preamble, no recap.',
  },
  {
    id: 'teacher',
    emoji: '🎓',
    label: 'Teacher',
    suffix:
      '\n\nStyle: teach — explain the why behind each step with a simple analogy or example, then give the steps. Check understanding with one short question at the end.',
  },
];

/** The system-prompt suffix for a style id (unknown ids behave like balanced). */
export function styleSuffix(style) {
  return ANSWER_STYLES.find((s) => s.id === style)?.suffix ?? '';
}

/** Cycles balanced → concise → teacher → balanced. */
export function nextStyle(style) {
  const i = ANSWER_STYLES.findIndex((s) => s.id === style);
  return ANSWER_STYLES[(i + 1) % ANSWER_STYLES.length].id;
}

/** Style metadata for the cycle button (falls back to the default). */
export function styleInfo(style) {
  return ANSWER_STYLES.find((s) => s.id === style) || ANSWER_STYLES[0];
}

// --- Per-question context chips -------------------------------------------

/**
 * Describes what was attached to a question as short chip labels, e.g.
 * ['🐞 Wifi keeps dropping', '💡 3 insights', '📚 2 KB matches', '🧠 deep'].
 * Empty/absent fields simply produce no chip.
 *
 * @param {{where?: string, problem?: string, insights?: number, matches?: number, deep?: boolean, style?: string}} [ctx]
 * @returns {string[]}
 */
export function contextChips(ctx = {}) {
  const chips = [];
  if (ctx.problem) chips.push(`🐞 ${ctx.problem}`);
  else if (ctx.where) chips.push(`📍 ${ctx.where}`);
  if (ctx.insights > 0) chips.push(`💡 ${ctx.insights} insight${ctx.insights === 1 ? '' : 's'}`);
  if (ctx.matches > 0) chips.push(`📚 ${ctx.matches} KB match${ctx.matches === 1 ? '' : 'es'}`);
  if (ctx.deep) chips.push('🧠 deep');
  if (ctx.style && ctx.style !== 'balanced') {
    const s = ANSWER_STYLES.find((x) => x.id === ctx.style);
    if (s) chips.push(`${s.emoji} ${s.label}`);
  }
  return chips;
}

// --- Prompt library -------------------------------------------------------

/**
 * Saves a prompt into the library: newest first, exact duplicates are moved
 * to the top instead of repeated, capped at `max` entries.
 * @param {{id: string, text: string, ts: number}[]} list
 * @param {string} text
 * @param {number} [max]
 */
export function addPrompt(list, text, max = 50) {
  const t = String(text || '').trim();
  if (!t) return list;
  const rest = list.filter((p) => p.text !== t);
  return [{ id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: t, ts: Date.now() }, ...rest].slice(0, max);
}

/** Removes a prompt by id (unknown ids leave the list untouched). */
export function removePrompt(list, id) {
  return list.filter((p) => p.id !== id);
}

/**
 * Follow-up chips shown after a finished reply. Reacts to what the reply
 * actually contains (steps, questions, code) layered on top of the category.
 * Pure — the UI just renders what comes back.
 *
 * @param {{section: string}} route
 * @param {object|null} session
 * @param {string} reply the assistant reply these chips sit under
 * @returns {string[]} up to 3 chips
 */
export function followupPrompts(route, session, reply = '') {
  const lower = String(reply).toLowerCase();
  const chips = [];

  // React to the shape of the answer first.
  if (/\b\d+\.\s/.test(reply)) chips.push('Which step should I do first?');
  if (/\?/.test(reply) && /clarif|question|not sure|need to know/.test(lower)) {
    chips.push('Let me answer your question');
  }
  if (/```|`[^`]+`/.test(reply)) chips.push('Explain that code line by line');
  if (lower.includes('risk') || lower.includes('could go wrong') || lower.includes('downside')) {
    chips.push('How likely is that risk?');
  }

  // Category-specific next moves fill the rest.
  const byCategory = {
    debugging: ['Give me a checklist to verify the fix', 'What could cause this to come back?'],
    decision: ['What would change your recommendation?', 'Turn this into a pros/cons table'],
    everyday: ["What's the first 5-minute action?", 'What am I most likely to skip?'],
  };
  const generic = ['Give me a concrete example', 'Summarize that in 3 bullets', 'What am I missing?'];
  const pool = [...(byCategory[session?.category] || []), ...generic];

  for (const chip of pool) {
    if (chips.length >= 3) break;
    if (!chips.includes(chip)) chips.push(chip);
  }
  return chips.slice(0, 3);
}
