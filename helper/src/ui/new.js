import { el, mount, toast } from './dom.js';
import { frameworks, getFramework } from '../frameworks/index.js';

export function renderNew(app, ctx, params = {}) {
  let selected = getFramework(params.category) ? params.category : 'everyday';

  const titleInput = el('input', {
    id: 'problem-title',
    class: 'input',
    type: 'text',
    placeholder: 'e.g. I keep procrastinating on my tax return',
    autocomplete: 'off',
    required: true,
  });

  const descInput = el('textarea', {
    class: 'input',
    rows: '3',
    placeholder: 'Optional — anything worth capturing before the guided steps.',
  });

  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });

  const cards = frameworks.map((f) => {
    const input = el('input', {
      type: 'radio',
      name: 'category',
      value: f.id,
      checked: f.id === selected,
      onChange: () => {
        selected = f.id;
        updateCards();
      },
    });
    const label = el(
      'label',
      { class: 'choice-card', dataset: { categoryId: f.id } },
      input,
      el('span', { class: 'framework-emoji small', 'aria-hidden': 'true', text: f.emoji }),
      el('span', { class: 'choice-title', text: f.label }),
      el('span', { class: 'choice-desc', text: f.tagline })
    );
    return { f, label, input };
  });

  function updateCards() {
    cards.forEach(({ label, input }) => {
      const on = input.value === selected;
      input.checked = on;
      label.classList.toggle('selected', on);
    });
  }

  function submit(event) {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) {
      error.hidden = false;
      error.textContent = 'Give it a title first — one line is enough.';
      titleInput.focus();
      return;
    }
    const session = ctx.store.create({
      title,
      category: selected,
      description: descInput.value,
    });
    toast('Problem created — let’s work it.');
    ctx.navigate(`/session/${session.id}`);
  }

  updateCards();

  mount(
    app,
    el(
      'section',
      { class: 'narrow' },
      el('a', { class: 'back-link', href: '#/', text: '← Home' }),
      el('h1', { text: 'New problem' }),
      el('p', { class: 'lede', text: 'One clear title beats a page of rumination. You can change everything later.' }),
      el(
        'form',
        { class: 'panel form', onSubmit: submit },
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: 'Title' }), titleInput),
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: 'Context (optional)' }), descInput),
        el('fieldset', { class: 'field' },
          el('legend', { class: 'field-label', text: 'Which framework fits?' }),
          el('div', { class: 'choice-grid' }, cards.map((c) => c.label))
        ),
        error,
        el(
          'div',
          { class: 'form-actions' },
          el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create & start' }),
          el('a', { class: 'btn btn-ghost', href: '#/', text: 'Cancel' })
        )
      )
    )
  );
}
