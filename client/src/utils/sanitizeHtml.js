const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export const escapeHtml = (value = '') => {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
};

/**
 * Browser DOMParser-based HTML sanitizer to eliminate XSS in email previews and reply threads.
 */
export const sanitizeHtml = (dirtyHtml = '') => {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';

  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return dirtyHtml.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(dirtyHtml, 'text/html');

    const forbiddenTags = ['script', 'iframe', 'object', 'embed', 'base', 'meta', 'link', 'form', 'svg', 'math'];
    forbiddenTags.forEach((tag) => {
      doc.querySelectorAll(tag).forEach((el) => el.remove());
    });

    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode();
    while (node) {
      const attrs = Array.from(node.attributes || []);
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || '').trim().toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc') {
          node.removeAttribute(attr.name);
        } else if (
          ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name) &&
          (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))
        ) {
          node.setAttribute(attr.name, '#');
        }
      }
      node = walker.nextNode();
    }

    return doc.body.innerHTML;
  } catch {
    return escapeHtml(dirtyHtml);
  }
};

/**
 * Neutralize Excel / CSV formula injection on exported spreadsheets.
 */
export const sanitizeSpreadsheetCell = (value) => {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
};
