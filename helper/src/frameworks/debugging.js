const text = (v) => (typeof v === 'string' ? v.trim() : '');

export const debuggingFramework = {
  id: 'debugging',
  label: 'Programming',
  emoji: '🐛',
  tagline: 'Debug methodically instead of thrashing',
  steps: [
    {
      id: 'goal',
      title: 'What were you trying to do?',
      type: 'textarea',
      prompt: 'Describe the intent, not the bug.',
      hint: 'Half of all bugs are “the code did exactly what you asked, not what you meant.”',
      placeholder: 'Render the list of invoices for the selected customer…',
    },
    {
      id: 'expected',
      title: 'What did you expect?',
      type: 'textarea',
      prompt: 'The behaviour you believed you would get.',
      hint: 'If you cannot state the expectation, you do not have a bug yet — you have a question.',
      placeholder: 'An array of invoice objects, newest first.',
    },
    {
      id: 'actual',
      title: 'What happened instead?',
      type: 'textarea',
      prompt: 'Paste the exact error text, first line plus stack trace.',
      hint: 'Copy the literal error — a paraphrase loses the details that identify the cause.',
      placeholder: "TypeError: Cannot read properties of undefined (reading 'map')\n    at InvoiceList …",
    },
    {
      id: 'repro',
      title: 'Smallest example that still fails?',
      type: 'textarea',
      prompt: 'The minimal input, file, or command that reproduces it.',
      hint: 'A minimal repro is 80% of the fix: it turns a mystery into a fact you can test against.',
      placeholder: 'invoiceList with one invoice where `items` is missing…',
    },
    {
      id: 'changed',
      title: 'What changed last?',
      type: 'choice',
      options: [
        'Nothing (it just broke)',
        'My code',
        'Dependencies',
        'Config or environment',
        'Data',
        'Not sure',
      ],
      hint: 'The last change before the failure is where the bug almost always entered.',
    },
  ],

  insights(answers = {}, ctx = {}) {
    const out = [];
    const expected = text(answers.expected);
    const actual = text(answers.actual);
    const repro = text(answers.repro);
    const changed = text(answers.changed);

    if (!actual) {
      out.push({ tone: 'warn', text: 'Paste the exact error — the first line plus the top stack frames beats a paraphrase every time.' });
    } else if (actual.length > 60) {
      out.push({ tone: 'good', text: 'Full error captured. Read it top-down: the last frame in *your* code is usually where the bug lives.' });
    }

    if (expected && actual) {
      out.push({ tone: 'info', text: 'Expectation and reality are now side by side — the gap between them is the bug, stated precisely.' });
    } else if (!expected) {
      out.push({ tone: 'warn', text: 'State the expectation explicitly. “Undefined behaviour” is a guess, not a spec.' });
    }

    if (!repro) {
      out.push({ tone: 'warn', text: 'Without a minimal repro you are debugging by vibes — shrink the input until it still fails.' });
    } else {
      out.push({ tone: 'good', text: 'You have a repro. Now change exactly one thing at a time and re-run it.' });
    }

    if (changed === 'Dependencies') {
      out.push({ tone: 'info', text: 'Dependency change: diff the versions first — a patch release has broken more code than any refactor.' });
    } else if (changed === 'Config or environment') {
      out.push({ tone: 'info', text: 'Environment change: check env vars, paths, casing, timezone, and “works locally” assumptions.' });
    } else if (changed === 'Data') {
      out.push({ tone: 'info', text: 'Data change: inspect the actual payload — nulls, empty arrays, and unexpected shapes hide here.' });
    } else if (changed === 'My code') {
      out.push({ tone: 'info', text: 'Your own change: `git diff` (or your editor’s local history) will usually show the bug within 30 seconds.' });
    } else if (changed === 'Nothing (it just broke)') {
      out.push({ tone: 'info', text: '“Nothing changed” is rarely true — check clocks, caches, rate limits, and upstream services first.' });
    }

    const matches = ctx.matches || [];
    if (matches.length) {
      out.push({
        tone: 'good',
        text: `Matched ${matches.length} known cause${matches.length > 1 ? 's' : ''} in the knowledge base — start with “${matches[0].title}.”`,
      });
    }

    return out;
  },

  plan(answers = {}, ctx = {}) {
    const items = [];
    const repro = text(answers.repro);
    const topMatch = (ctx.matches || [])[0];

    items.push({
      text: repro
        ? 'Confirm the repro fails on demand, in the smallest possible case.'
        : 'Build the smallest reproducible example — cut inputs until it still fails.',
      when: 'Now',
    });

    items.push({
      text: topMatch
        ? `Try the top matched cause first: ${topMatch.title}`
        : 'Change exactly one thing, re-run the repro, and keep what works.',
      when: 'Next',
    });

    items.push({
      text: 'Add a guard or a regression test so this failure cannot come back silently.',
      when: 'This week',
    });

    return items;
  },
};
