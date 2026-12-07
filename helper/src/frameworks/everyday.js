const text = (v) => (typeof v === 'string' ? v.trim() : '');
const lines = (v) => text(v).split('\n').map((s) => s.trim()).filter(Boolean);
const clip = (v, n = 110) => {
  const s = text(v).replace(/\s+/g, ' ');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/**
 * Framework for nagging real-life problems: describe, take stock,
 * find what's controllable, commit to the smallest step.
 */
export const everydayFramework = {
  id: 'everyday',
  label: 'Everyday life',
  emoji: '🌿',
  tagline: 'Untangle a nagging real-life problem',
  steps: [
    {
      id: 'what',
      title: "What's going on?",
      type: 'textarea',
      prompt: 'Describe the problem in your own words.',
      hint: 'Plain words. It does not need to be fair, complete, or even fully formed.',
      placeholder: 'e.g. I keep saying yes to extra work and my own tasks slip to the weekend…',
    },
    {
      id: 'tried',
      title: 'What have you already tried?',
      type: 'list',
      prompt: 'Anything — even half-attempts.',
      hint: 'One attempt per line. Leave blank if you have not started yet.',
      placeholder: 'Set a reminder that I ignored\nAsked a colleague to take one thing off my plate',
    },
    {
      id: 'cost',
      title: 'What happens if nothing changes?',
      type: 'textarea',
      prompt: 'Be concrete: money, time, stress, a relationship, an opportunity.',
      hint: 'If you cannot answer this, the problem stays optional — and optional problems never get solved.',
      placeholder: 'Another month of weekend catch-up, and the project I care about keeps sliding…',
    },
    {
      id: 'control',
      title: "What's actually in your control?",
      type: 'list',
      prompt: 'List the parts you can change yourself.',
      hint: 'One per line. If the list is empty, shrink the problem until something appears on it.',
      placeholder: 'How quickly I reply to requests\nWhat I say yes to on Monday mornings',
    },
    {
      id: 'smallest',
      title: 'The smallest next step?',
      type: 'textarea',
      prompt: 'Something you could do in 15 minutes that you would actually do.',
      hint: 'If it takes longer than 15 minutes, it is not the smallest step yet.',
      placeholder: 'Block 30 minutes Friday morning and decline one non-urgent request in writing.',
    },
  ],

  insights(answers = {}) {
    const out = [];
    const what = text(answers.what);
    const tried = lines(answers.tried);
    const cost = text(answers.cost);
    const control = lines(answers.control);
    const smallest = text(answers.smallest);

    if (!what) {
      out.push({ tone: 'warn', text: 'Start with a rough description — two messy sentences beat a blank page.' });
    } else if (what.length < 40) {
      out.push({ tone: 'warn', text: "Still fuzzy. Try naming who/what/when: 'I keep doing X, and it costs me Y.'" });
    } else {
      out.push({ tone: 'good', text: 'Clear problem statement — you have moved past “something is off.”' });
    }

    if (what && tried.length === 0) {
      out.push({ tone: 'info', text: 'Nothing tried yet, which is fine: your first move is a 15-minute experiment you can undo.' });
    } else if (tried.length >= 3) {
      out.push({ tone: 'good', text: `You have run ${tried.length} attempts — mine them for what actually changed anything.` });
    }

    if (what && !cost) {
      out.push({ tone: 'warn', text: 'Name the cost of staying stuck. Without it, this problem keeps losing to your inbox.' });
    }

    if (what && control.length === 0) {
      out.push({ tone: 'warn', text: 'No controllable items listed — a plan with zero levers is just a complaint.' });
    } else if (control.length >= 3) {
      out.push({ tone: 'good', text: `${control.length} levers available — start with the cheapest one, not the most dramatic.` });
    }

    if (control.length && !smallest) {
      out.push({ tone: 'warn', text: 'Pick one controllable item and shrink it to a 15-minute step.' });
    } else if (smallest.length > 140) {
      out.push({ tone: 'warn', text: 'That step is too big — cut it until it fits in 15 minutes.' });
    } else if (smallest) {
      out.push({ tone: 'good', text: 'You have a doable first move. Doing it today is worth more than a perfect plan.' });
    }

    return out;
  },

  plan(answers = {}) {
    const smallest = text(answers.smallest);
    const controls = lines(answers.control);
    const items = [];

    items.push({
      text: smallest
        ? `Do: ${clip(smallest, 140)}`
        : 'Write down the smallest 15-minute step for this problem.',
      when: 'Today',
    });

    items.push(
      controls.length
        ? { text: `Move one item from your in-control list: ${clip(controls[0], 100)}`, when: 'This week' }
        : { text: 'Add one thing you genuinely control to this session.', when: 'Today' }
    );

    items.push({ text: 'Re-open this session: mark it solved, or revise what changed.', when: 'In 48 hours' });

    return items;
  },
};
