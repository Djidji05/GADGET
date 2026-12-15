/**
 * Strict allowlist HTML sanitizer using browser DOMParser.
 * Mitigates XSS, mXSS (<template>/<noscript>/raw-text), protocol-relative URLs,
 * unsafe URL attributes (srcset/poster/formaction), and DOM clobbering (id/name).
 */

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'small', 'span', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time',
  'tr', 'u', 'ul', 'video', 'source'
])

const STRIP_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'applet', 'frame', 'frameset',
  'template', 'noscript', 'noembed', 'noframes', 'xmp', 'plaintext', 'title',
  'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'option',
  'base', 'meta', 'link', 'portal', 'fencedframe', 'marquee'
])

const ALLOWED_ATTRS = new Set([
  'href', 'src', 'alt', 'title', 'class', 'target', 'rel',
  'width', 'height', 'colspan', 'rowspan', 'loading', 'controls',
  'datetime', 'dir', 'lang', 'type'
])

const URL_ATTRS = new Set(['href', 'src', 'poster', 'formaction', 'action', 'xlink:href', 'data', 'background', 'cite', 'ping'])

// Allow http:, https:, mailto:, tel:, single-leading-slash relative paths (not //), and #fragments
const SAFE_URL_REGEX = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i

function isSafeUrl(raw: string): boolean {
  const cleaned = raw.replace(/[\u0000-\u0020\u007F]+/g, '')
  if (!cleaned) return false
  return SAFE_URL_REGEX.test(cleaned)
}

function sanitizeNode(parent: Node): void {
  const children = Array.from(parent.childNodes)

  for (const child of children) {
    if (child.nodeType === Node.COMMENT_NODE) {
      parent.removeChild(child)
      continue
    }

    if (child.nodeType !== Node.ELEMENT_NODE) {
      continue
    }

    const el = child as Element
    const tag = el.tagName.toLowerCase()

    if (STRIP_CONTENT_TAGS.has(tag)) {
      parent.removeChild(el)
      continue
    }

    if (!ALLOWED_TAGS.has(tag)) {
      // Unwrap disallowed non-dangerous container tags, keeping sanitized text/children
      sanitizeNode(el)
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el)
      }
      parent.removeChild(el)
      continue
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const value = attr.value.trim()

      if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) {
        el.removeAttribute(attr.name)
        continue
      }

      if (URL_ATTRS.has(name)) {
        if (!isSafeUrl(value)) {
          el.removeAttribute(attr.name)
          continue
        }
      }

      if (name === 'target') {
        if (value.toLowerCase() === '_blank') {
          el.setAttribute('target', '_blank')
          el.setAttribute('rel', 'noopener noreferrer')
        } else {
          el.removeAttribute('target')
        }
      }
    }

    sanitizeNode(el)
  }
}

export function sanitizeHtml(dirtyHtml: string | null | undefined): string {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') return ''
  if (typeof DOMParser === 'undefined') {
    return dirtyHtml.replace(/[<>]/g, '')
  }

  const parser = new DOMParser()
  const doc = parser.parseFromString(dirtyHtml, 'text/html')
  sanitizeNode(doc.body)
  return doc.body.innerHTML
}

export default sanitizeHtml
