/**
 * =====================================================================
 * UTILITY HELPERS FOR DEBATE APPLICATION
 * =====================================================================
 *
 * This file contains small, dependency-free utility functions used throughout
 * the debate application. These helpers handle:
 * - Generating unique IDs for posts
 * - HTML escaping for security (though React handles this automatically)
 * - Deep copying objects to maintain immutability
 *
 * All functions are pure and have no side effects.
 */

/**
 * Generate a pseudo-unique ID for posts (questions and replies)
 *
 * Creates an ID by combining:
 * - A prefix (e.g., 'q' for question, 'r' for reply)
 * - Current timestamp (milliseconds since epoch)
 * - Random number (0-999)
 *
 * Example output: "q-1702475844123-456" or "r-1702475844567-789"
 *
 * NOTE: This is NOT cryptographically secure. It's designed for UI/local usage only.
 * For production, you'd want server-generated UUIDs or a more robust ID system.
 *
 * The combination of timestamp + random makes collisions extremely unlikely for
 * a single-user application, but wouldn't be suitable for a multi-user system
 * where IDs need to be globally unique.
 *
 * @param {string} prefix - Prefix for the ID (defaults to 'id')
 * @returns {string} - Generated unique ID
 *
 * @example
 * generateUniqueId('q')  // Returns: "q-1702475844123-456"
 * generateUniqueId('r')  // Returns: "r-1702475844567-789"
 */
// Helper to pad numbers with leading zeros
const pad = (n, len = 2) => String(n).padStart(len, '0');

// Format timestamp as DD.MM.YYYY.HH.MM.SS.MS
const formatTimestampForId = (date = new Date()) => {
  const dd = pad(date.getDate());
  const mm = pad(date.getMonth() + 1);
  const yyyy = date.getFullYear();
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  const ms = String(date.getMilliseconds());
  return `${dd}.${mm}.${yyyy}.${hh}.${min}.${ss}.${ms}`;
};

/**
 * Generate a pseudo-unique ID for posts using a human-readable timestamp.
 * Example: "r21.06.2026.02.59.12.123-837"
 */
export const generateUniqueId = (prefix = 'id') =>
  `${prefix}${formatTimestampForId(new Date())}-${Math.floor(Math.random() * 1000)}`;

// Ensure URLs have a protocol; prepend http:// if missing
export const normalizeUrl = (url) => {
  if (!url) return '';
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // If starts with www., still prepend http://
  return `http://${trimmed}`;
};

/**
 * Escape HTML special characters to prevent XSS attacks
 *
 * Converts potentially dangerous HTML characters into safe entities:
 * - & becomes &amp;
 * - < becomes &lt;
 * - > becomes &gt;
 *
 * NOTE: In React, this function is actually NOT needed because React automatically
 * escapes text content when you use JSX like {text}. We keep it here for reference,
 * but the Card component doesn't use it anymore.
 *
 * This would only be necessary if you were using dangerouslySetInnerHTML or
 * manipulating the DOM directly outside of React.
 *
 * @param {string} text - The text to escape
 * @returns {string} - HTML-safe text with special characters escaped
 *
 * @example
 * escapeHtml('<script>alert("xss")</script>')
 * // Returns: '&lt;script&gt;alert("xss")&lt;/script&gt;'
 *
 * escapeHtml('Rock & Roll')
 * // Returns: 'Rock &amp; Roll'
 */
export const escapeHtml = (text = '') => {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * Create a deep copy of a JSON-serializable object
 *
 * This is used to maintain immutability when updating React state. Instead of
 * mutating the original state object, we create a deep copy, modify the copy,
 * and then set that as the new state.
 *
 * HOW IT WORKS:
 * 1. JSON.stringify() converts the object to a JSON string
 * 2. JSON.parse() converts it back to a new object
 * 3. This creates a completely new object with no references to the original
 *
 * LIMITATIONS:
 * - Only works with JSON-serializable data (no functions, undefined, Date objects, etc.)
 * - Relatively slow for very large objects (but fine for typical debate data)
 * - Loses any non-JSON data (functions, symbols, undefined values, etc.)
 *
 * For this app, it's perfect because our debate data is pure JSON (strings, numbers,
 * arrays, and objects only).
 *
 * IMMUTABILITY EXAMPLE:
 * Without deepCopy:
 *   const newData = prev;           // Same reference!
 *   newData.questions.push(q);      // Mutates original state (BAD!)
 *
 * With deepCopy:
 *   const newData = deepCopy(prev); // New object, no shared references
 *   newData.questions.push(q);      // Only modifies the copy (GOOD!)
 *
 * @param {any} obj - The object to deep copy (must be JSON-serializable)
 * @returns {any} - A deep copy of the object
 *
 * @example
 * const original = { questions: [{id: 1, text: 'Q1'}] };
 * const copy = deepCopy(original);
 * copy.questions.push({id: 2, text: 'Q2'});
 * // original.questions still has only 1 item
 * // copy.questions now has 2 items
 */
export const deepCopy = (obj) => JSON.parse(JSON.stringify(obj));

/**
 * Sanitize HTML by removing dangerous elements and attributes
 * Used when rendering user-generated HTML content safely
 */
export const sanitizeHtml = (html = '') => {
  if (typeof html !== 'string') return '';
  
  const temp = document.createElement('div');
  temp.innerHTML = html;
  
  temp.querySelectorAll('script').forEach(el => el.remove());
  
  temp.querySelectorAll('*').forEach(el => {
    Array.from(el.attributes).forEach(attr => {
      if (attr.name.startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    });
    if (el.tagName === 'A' && el.href && el.href.trim().toLowerCase().startsWith('javascript:')) {
      el.removeAttribute('href');
    }
    if ((el.tagName === 'IMG' || el.tagName === 'IFRAME' || el.tagName === 'VIDEO') && el.src && el.src.trim().toLowerCase().startsWith('javascript:')) {
      el.removeAttribute('src');
    }
  });
  
  return temp.innerHTML;
};

/**
 * Safely truncate HTML content to a maximum character length
 * Preserves HTML structure by truncating at text nodes
 */
export const truncateHtml = (html, maxLength) => {
  if (!html || typeof html !== 'string') return '';
  // Create a temporary div to extract plain text
  const temp = document.createElement('div');
  temp.innerHTML = html;
  const plain = temp.textContent || '';
  if (plain.length <= maxLength) return html;
  // Truncate plain text and append ellipsis
  const truncated = plain.slice(0, maxLength) + '...';
  // Return as plain text (no HTML) to ensure consistent length
  return truncated;
};

/**
 * Clean rich text HTML by stripping unnecessary attributes and styles
 * Preserves semantic structure while removing bloat from pasted content
 */
export const cleanRichText = (html = '') => {
  if (typeof html !== 'string') return '';
  
  const temp = document.createElement('div');
  temp.innerHTML = html;
  
  const ALLOWED_TAGS = new Set([
    'P', 'BR', 'B', 'I', 'U', 'STRONG', 'EM', 'A', 'UL', 'OL', 'LI',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'CODE',
    'SPAN', 'DIV', 'TABLE', 'TR', 'TD', 'TH', 'THEAD', 'TBODY'
  ]);
  
  const ALLOWED_ATTRS = new Set(['HREF', 'TARGET', 'REL']);
  
  function cleanNode(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tagName = node.tagName;
      
      if (!ALLOWED_TAGS.has(tagName)) {
        while (node.firstChild) {
          node.parentNode.insertBefore(node.firstChild, node);
        }
        node.remove();
        return;
      }
      
      Array.from(node.attributes).forEach(attr => {
        if (!ALLOWED_ATTRS.has(attr.name.toUpperCase())) {
          node.removeAttribute(attr.name);
        }
      });
      
      if (tagName === 'A') {
        const href = node.getAttribute('href');
        if (href && href.trim().toLowerCase().startsWith('javascript:')) {
          node.removeAttribute('href');
        } else if (!href) {
          node.removeAttribute('href');
        }
      }
      
      Array.from(node.childNodes).forEach(cleanNode);
    }
  }
  
  Array.from(temp.childNodes).forEach(cleanNode);
  
  let cleaned = temp.innerHTML;
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/> <\//g, '><');
  
  return cleaned;
};

/**
 * Safely extract plain text from an HTML string
 * Strips all HTML tags and returns trimmed plain text
 */
export const extractPlainText = (html = '') => {
  if (!html || typeof html !== 'string') return '';
  if (typeof document !== 'undefined') {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    return (temp.textContent || temp.innerText || '').trim();
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
};

/**
 * Check if a question or any of its nested replies matches a keyword or tag
 * @param {object} question - Question object with nested replies
 * @param {string} filterTerm - Search keyword or tag
 * @returns {object} { matches, questionMatch, matchingReplyIds, replyMatchCount }
 */
export const searchDebateThread = (question, filterTerm) => {
  if (!filterTerm || !filterTerm.trim()) {
    return { matches: true, questionMatch: false, matchingReplyIds: new Set(), replyMatchCount: 0 };
  }

  const term = filterTerm.trim().toLowerCase();
  const matchingReplyIds = new Set();

  // Check question text, tags, author, and uniqueId
  const qText = extractPlainText(question.text || '').toLowerCase();
  const qTags = (question.tag || '').toLowerCase().split(',').map(t => t.trim());
  const qAuthor = (question.author || '').toLowerCase();
  const qUniqueId = (question.uniqueId || '').toLowerCase();

  const questionMatch =
    qText.includes(term) ||
    qTags.some(t => t.includes(term)) ||
    qAuthor.includes(term) ||
    qUniqueId.includes(term);

  // Recursively inspect all replies
  const checkReplies = (replies) => {
    if (!Array.isArray(replies)) return;
    for (const r of replies) {
      const rText = extractPlainText(r.text || '').toLowerCase();
      const rAuthor = (r.author || '').toLowerCase();
      const rUniqueId = (r.uniqueId || '').toLowerCase();

      if (rText.includes(term) || rAuthor.includes(term) || rUniqueId.includes(term)) {
        matchingReplyIds.add(r.id);
      }
      if (Array.isArray(r.replies) && r.replies.length > 0) {
        checkReplies(r.replies);
      }
    }
  };

  checkReplies(question.replies);

  const matches = questionMatch || matchingReplyIds.size > 0;
  return {
    matches,
    questionMatch,
    matchingReplyIds,
    replyMatchCount: matchingReplyIds.size
  };
};

/**
 * Count total descendant replies recursively in a node
 */
export const countTotalReplies = (node) => {
  if (!node || !Array.isArray(node.replies) || node.replies.length === 0) return 0;
  let count = node.replies.length;
  for (const r of node.replies) {
    count += countTotalReplies(r);
  }
  return count;
};

/**
 * Check if a node has any descendant reply matching the search
 * @param {object} node - Question or Reply node
 * @param {Set<string>} matchingReplyIds - Set of matching reply IDs from searchDebateThread
 * @returns {boolean}
 */
export const hasDescendantMatch = (node, matchingReplyIds) => {
  if (!node || !Array.isArray(node.replies) || !matchingReplyIds || matchingReplyIds.size === 0) {
    return false;
  }
  for (const child of node.replies) {
    if (matchingReplyIds.has(child.id) || hasDescendantMatch(child, matchingReplyIds)) {
      return true;
    }
  }
  return false;
};


