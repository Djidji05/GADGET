const BLOCKED_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'style',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'textarea',
  'button',
  'select'
]);

const SAFE_URL_PROTOCOLS = /^(https?:|mailto:|tel:|\/|#)/i;

/**
 * Sanitizes untrusted HTML before rendering with v-html to prevent stored/reflected XSS.
 */
export const sanitizeHtml = (dirtyHtml?: string | null): string => {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return dirtyHtml.replace(/[<>]/g, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(dirtyHtml, 'text/html');

  const cleanNode = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        child.remove();
        continue;
      }

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();

        if (name.startsWith('on') || name === 'style' || name === 'srcdoc') {
          child.removeAttribute(attr.name);
          continue;
        }

        if (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') {
          if (!SAFE_URL_PROTOCOLS.test(value)) {
            child.removeAttribute(attr.name);
          }
        }
      }

      if (tag === 'a' && child.getAttribute('target') === '_blank') {
        child.setAttribute('rel', 'noopener noreferrer');
      }

      cleanNode(child);
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
};
