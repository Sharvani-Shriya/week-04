'use strict';

// Event codes: 2-5 uppercase letters, a hyphen, 4 digits (e.g. TECH-2026).
const EVENT_CODE_PATTERN = /^[A-Z]{2,5}-\d{4}$/;
const NAME_MAX = 80;
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 10;
const MAX_OFFSET = 10000;

const rules = {
  attendeeName(value) {
    if (typeof value !== 'string') return 'must be a string';
    const length = value.trim().length;
    if (length < 1 || length > NAME_MAX) return `must be 1-${NAME_MAX} characters`;
    if (/[\u0000-\u001f\u007f]/.test(value)) return 'must not contain control characters';
    return null;
  },
  eventCode(value) {
    if (typeof value !== 'string') return 'must be a string';
    if (!EVENT_CODE_PATTERN.test(value)) return 'must be 2-5 uppercase letters, a hyphen and 4 digits';
    return null;
  },
  attended(value) {
    return typeof value === 'boolean' ? null : 'must be a boolean';
  },
};

/** Validates a POST body (partial=false) or PATCH body (partial=true). */
function validateRegistration(body, { partial = false } = {}) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: [{ field: 'body', message: 'must be a JSON object' }] };
  }
  const errors = [];
  for (const key of Object.keys(body)) {
    // Object.hasOwn stops keys such as "constructor" matching the prototype.
    if (!Object.hasOwn(rules, key)) errors.push({ field: key.slice(0, 40), message: 'unknown field' });
  }
  const value = {};
  for (const [field, check] of Object.entries(rules)) {
    if (!Object.hasOwn(body, field)) {
      if (!partial) errors.push({ field, message: 'is required' });
      continue;
    }
    const message = check(body[field]);
    if (message) errors.push({ field, message });
    else value[field] = field === 'attendeeName' ? body[field].trim() : body[field];
  }
  if (partial && Object.keys(body).length === 0) {
    errors.push({ field: 'body', message: 'must contain at least one field' });
  }
  return errors.length ? { errors } : { value };
}

/** Validates ?attended=true|false&limit=1..50&offset=0..10000 */
function validateListQuery(params) {
  const errors = [];
  const value = { limit: DEFAULT_LIMIT, offset: 0 };
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    const raw = all[0];
    if (!['attended', 'limit', 'offset'].includes(key)) {
      errors.push({ field: key.slice(0, 40), message: 'unknown query parameter' });
    } else if (all.length > 1) {
      errors.push({ field: key, message: 'must be given only once' });
    } else if (key === 'attended') {
      if (raw === 'true' || raw === 'false') value.attended = raw === 'true';
      else errors.push({ field: key, message: 'must be true or false' });
    } else {
      const [min, max] = key === 'limit' ? [1, MAX_LIMIT] : [0, MAX_OFFSET];
      const n = Number(raw);
      if (/^\d+$/.test(raw) && n >= min && n <= max) value[key] = n;
      else errors.push({ field: key, message: `must be an integer from ${min} to ${max}` });
    }
  }
  return errors.length ? { errors } : { value };
}

module.exports = { validateRegistration, validateListQuery };
