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
 * Strip dangerous executable HTML constructs from user/inbound email templates & replies.
 */
export const sanitizeEmailHtml = (html = '') => {
  if (!html || typeof html !== 'string') return '';

  return html
    // Remove script, iframe, object, embed, form, meta, base tags and contents where applicable
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<(?:embed|base|meta|form)\b[^>]*>/gi, '')
    .replace(/<\/(?:embed|base|meta|form)>/gi, '')
    // Strip inline event handlers (onclick=, onerror=, onload=, etc.)
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript:, vbscript:, data:text/html URIs in href/src/action/background
    .replace(/\b(href|src|action|poster|background)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html):[^"']*\2/gi, '$1=$2#$2')
    .replace(/\b(href|src|action|poster|background)\s*=\s*(?:javascript|vbscript|data:text\/html):[^\s>]+/gi, '$1="#"');
};
