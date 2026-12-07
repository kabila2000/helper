/**
 * Minimal Markdown -> HTML for AI chat replies.
 * Escapes everything first, so model output can never inject markup.
 * Supported: code fences, headings, hr, blockquotes, ul/ol, bold, italic,
 * inline code, links.
 */

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inline(src) {
  let out = src;
  // Inline code first so its contents survive the other passes untouched.
  out = out.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener noreferrer" target="_blank">$1</a>');
  return out;
}

function listBlock(lines, ordered) {
  const items = lines.map((l) => l.replace(ordered ? /^\d+\.\s+/ : /^[-*+]\s+/, ''));
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`;
}

/** Renders Markdown to safe HTML. */
export function mdToHtml(markdown) {
  const src = escapeHtml(String(markdown ?? ''));

  // 1. Pull out fenced code blocks so nothing inside them is processed.
  const fences = [];
  let text = src.replace(/```[a-zA-Z]*\n?([\s\S]*?)```/g, (_, code) => {
    fences.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
    return `\u0000FENCE${fences.length - 1}\u0000`;
  });

  const blocks = [];
  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (/^\u0000FENCE\d+\u0000$/.test(line.trim())) {
      blocks.push(line.trim());
      i++;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push('<hr />');
      i++;
      continue;
    }
    if (line.startsWith('&gt; ')) {
      const quote = [];
      while (i < lines.length && lines[i].startsWith('&gt; ')) {
        quote.push(lines[i].slice(5));
        i++;
      }
      blocks.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
      continue;
    }

    const isUl = /^[-*+]\s+/.test(line);
    const isOl = /^\d+\.\s+/.test(line);
    if (isUl || isOl) {
      const group = [];
      while (i < lines.length && (/^[-*+]\s+/.test(lines[i]) || /^\d+\.\s+/.test(lines[i]))) {
        group.push(lines[i]);
        i++;
      }
      blocks.push(listBlock(group, isOl));
      continue;
    }

    const para = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !/^&gt; /.test(lines[i]) &&
      !/^\u0000FENCE\d+\u0000$/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(`<p>${inline(para.join(' '))}</p>`);
  }

  return blocks
    .map((b) => (b.startsWith('\u0000FENCE') ? fences[Number(b.match(/\d+/)[0])] : b))
    .join('\n');
}
