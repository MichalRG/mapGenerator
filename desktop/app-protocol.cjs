'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_URL = 'app://fmg/';
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.map': 'application/json',
};

function isAppUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.host === 'fmg' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function contained(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function serveApp(request, browserRoot) {
  const refuse = (status) => new Response(null, { status });
  if (!isAppUrl(request.url) || !['GET', 'HEAD'].includes(request.method)) return refuse(403);
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); }
  catch { return refuse(400); }
  if (pathname.includes('\\') || pathname.includes('\0') ||
      pathname.split('/').some((part) => part === '..' || part === '.')) return refuse(403);
  try {
    const root = await fs.realpath(browserRoot);
    let file = path.resolve(root, '.' + pathname);
    if (!contained(root, file)) return refuse(403);
    try {
      file = await fs.realpath(file);
      if (!contained(root, file)) return refuse(403);
      if (!(await fs.stat(file)).isFile()) file = path.join(root, 'index.html');
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      file = path.join(root, 'index.html');
    }
    file = await fs.realpath(file);
    if (!contained(root, file)) return refuse(403);
    let body = request.method === 'HEAD' ? null : await fs.readFile(file);
    if (body && file === path.join(root, 'index.html')) {
      const html = body.toString('utf8');
      const styled = withoutStylesheetLoader(html);
      if (styled !== html) body = Buffer.from(styled, 'utf8');
    }
    return new Response(body, {
      headers: {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return refuse(500);
  }
}

function withoutStylesheetLoader(html) {
  // Skip comments and inert/raw-text content; do not reserialize the document.
  const markup = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|noscript|xmp|iframe|noembed|noframes)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)|<plaintext\b[\s\S]*$|<(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const loader = /^<link rel="stylesheet" href="(styles-[A-Za-z0-9]+\.css)" media="print" onload="this\.media='all'">$/;
  return html.replace(markup, (tag) =>
    tag.replace(loader, '<link rel="stylesheet" href="$1">'));
}

module.exports = { APP_URL, isAppUrl, contained, serveApp };
