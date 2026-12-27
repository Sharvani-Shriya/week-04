'use strict';

const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { validateRegistration, validateListQuery } = require('./validation');

const MAX_BODY_BYTES = 10 * 1024;

class ApiError extends Error {
  constructor(status, code, message, details = [], headers = {}) {
    super(message);
    Object.assign(this, { status, code, details, headers });
  }
}

function send(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, headers);
    return res.end();
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      // Keep draining oversized bodies without storing them, so the client gets the 413.
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) {
        return reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 10 KB'));
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function checked(result) {
  if (result.errors) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', result.errors);
  }
  return result.value;
}

function methodNotAllowed(allow) {
  return new ApiError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', [], { Allow: allow });
}

function createServer() {
  const store = new Map(); // in memory only: cleared on restart

  async function route(req, res) {
    const [path, ...query] = req.url.split('?');

    if (path === '/registrations') {
      if (req.method === 'GET') {
        const { attended, limit, offset } = checked(validateListQuery(new URLSearchParams(query.join('?'))));
        let items = [...store.values()];
        if (attended !== undefined) items = items.filter((r) => r.attended === attended);
        return send(res, 200, { data: items.slice(offset, offset + limit), total: items.length, limit, offset });
      }
      if (req.method === 'POST') {
        const value = checked(validateRegistration(await readJson(req)));
        const record = { id: randomUUID(), ...value };
        store.set(record.id, record);
        return send(res, 201, { data: record }, { Location: `/registrations/${record.id}` });
      }
      throw methodNotAllowed('GET, POST');
    }

    const match = path.match(/^\/registrations\/([^/]+)$/);
    if (match) {
      if (!['GET', 'PATCH', 'DELETE'].includes(req.method)) throw methodNotAllowed('GET, PATCH, DELETE');
      const id = match[1];
      const notFound = () => new ApiError(404, 'NOT_FOUND', 'Registration not found');
      if (!store.has(id)) throw notFound();
      if (req.method === 'GET') return send(res, 200, { data: store.get(id) });
      if (req.method === 'DELETE') {
        store.delete(id);
        return send(res, 204);
      }
      const changes = checked(validateRegistration(await readJson(req), { partial: true }));
      // Re-read: the record may have been deleted while the body was arriving.
      const current = store.get(id);
      if (!current) throw notFound();
      const updated = { ...current, ...changes };
      store.set(id, updated);
      return send(res, 200, { data: updated });
    }

    throw new ApiError(404, 'NOT_FOUND', 'Route not found');
  }

  return http.createServer((req, res) => {
    route(req, res).catch((error) => {
      let known = error;
      if (!(error instanceof ApiError)) {
        console.error(error); // details stay in the server log
        known = new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
      }
      const { status, code, message, details, headers } = known;
      send(res, status, { error: { code, message, details } }, headers);
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, '127.0.0.1', () => console.log(`Listening on http://127.0.0.1:${port}`));
}

module.exports = { createServer };
