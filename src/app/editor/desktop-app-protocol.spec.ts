/// <reference types="node" />

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

interface ProtocolFixtureApi {
  serveApp(request: { url: string; method: string }, browserRoot: string): Promise<Response>;
}

const { serveApp } = createRequire(resolve(process.cwd(), 'package.json'))(
  './desktop/app-protocol.cjs',
) as ProtocolFixtureApi;

const EXPECTED_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
const FIRST_HREF = 'styles-K5GKQSAW.css';
const SECOND_HREF = 'styles-B7X9Q2R4.css';
const FIRST_LOADER = `<link rel="stylesheet" href="${FIRST_HREF}" media="print" onload="this.media='all'">`;
const SECOND_LOADER = `<link rel="stylesheet" href="${SECOND_HREF}" media="print" onload="this.media='all'">`;
const PRESERVED_MARKUP = [
  '<meta name="description" content="Fantasy maps: îles">',
  '<link rel="stylesheet" href="normal.css">',
  '<link rel="stylesheet" href="print.css" media="print">',
  `<link rel="stylesheet" href="styles-PRINT123.css" media="print">`,
  `<link rel="stylesheet" href="terrain-K5GKQSAW.css" media="print" onload="this.media='all'">`,
  `<link rel="stylesheet" href="styles-OTHER123.css" media="print" onload="unrelated()">`,
  `<noscript><link rel="stylesheet" href="${FIRST_HREF}"></noscript>`,
  `<!-- ${FIRST_LOADER} -->`,
  `<script>const example = \`${FIRST_LOADER}\`;</script>`,
  `<style>/* ${SECOND_LOADER} */</style>`,
  `<textarea>${FIRST_LOADER}</textarea>`,
  '<button onclick="unrelated()">Keep this handler blocked by CSP</button>',
].join('\n');
const INDEX_PREFIX = '<!doctype html>\n<html><head>\n';
const INDEX_SUFFIX = '\n</head><body><app-root></app-root></body></html>\n';
const INDEX_WITH_LOADERS = INDEX_PREFIX + FIRST_LOADER + '\n' + PRESERVED_MARKUP +
  '\n' + SECOND_LOADER + INDEX_SUFFIX;
const EXPECTED_INDEX = INDEX_PREFIX + `<link rel="stylesheet" href="${FIRST_HREF}">` +
  '\n' + PRESERVED_MARKUP + '\n' + `<link rel="stylesheet" href="${SECOND_HREF}">` +
  INDEX_SUFFIX;
const INDEX_WITHOUT_LOADERS = INDEX_PREFIX + PRESERVED_MARKUP + INDEX_SUFFIX;
const CSS_BYTES = new TextEncoder().encode('html,body{height:100%;margin:0}\n/* îles */\n');

function expectResourceHeaders(response: Response, contentType: string): void {
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers.entries())).toEqual({
    'cache-control': 'no-store',
    'content-security-policy': EXPECTED_CSP,
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
  });
}

describe('DK1b desktop stylesheet protocol', () => {
  let browserRoot: string;

  beforeEach(async () => {
    browserRoot = await mkdtemp(join(tmpdir(), 'fmg-dk1b-protocol-'));
    await mkdir(join(browserRoot, 'help'));
    await writeFile(join(browserRoot, 'index.html'), INDEX_WITH_LOADERS);
    await writeFile(join(browserRoot, FIRST_HREF), CSS_BYTES);
    await writeFile(join(browserRoot, SECOND_HREF), CSS_BYTES);
    await writeFile(join(browserRoot, 'help', 'index.html'), INDEX_WITH_LOADERS);
  });

  afterEach(async () => {
    if (browserRoot) await rm(browserRoot, { recursive: true, force: true });
  });

  it('DK1b serves global styles without the inline loader on index routes', async () => {
    for (const url of ['app://fmg/', 'app://fmg/index.html', 'app://fmg/maps/old-world']) {
      const response = await serveApp({ url, method: 'GET' }, browserRoot);
      expectResourceHeaders(response, 'text/html; charset=utf-8');
      const body = await response.text();
      expect(body, url).toBe(EXPECTED_INDEX);
    }
    expect(await readFile(join(browserRoot, 'index.html'), 'utf8')).toBe(INDEX_WITH_LOADERS);
  });

  it('DK1b preserves an index without an active Angular stylesheet loader byte for byte', async () => {
    await writeFile(join(browserRoot, 'index.html'), INDEX_WITHOUT_LOADERS);
    const response = await serveApp({ url: 'app://fmg/', method: 'GET' }, browserRoot);
    expectResourceHeaders(response, 'text/html; charset=utf-8');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(new TextEncoder().encode(INDEX_WITHOUT_LOADERS)),
    );
    expect(await readFile(join(browserRoot, 'index.html'), 'utf8')).toBe(INDEX_WITHOUT_LOADERS);
  });

  it('DK1b preserves empty HEAD bodies and the index GET status and headers', async () => {
    for (const url of ['app://fmg/', 'app://fmg/index.html', 'app://fmg/maps/old-world']) {
      const get = await serveApp({ url, method: 'GET' }, browserRoot);
      const head = await serveApp({ url, method: 'HEAD' }, browserRoot);
      expectResourceHeaders(get, 'text/html; charset=utf-8');
      expect(head.status).toBe(get.status);
      expect(Object.fromEntries(head.headers.entries())).toEqual(
        Object.fromEntries(get.headers.entries()),
      );
      expect((await head.arrayBuffer()).byteLength).toBe(0);
    }
  });

  it('DK1b preserves CSS assets and separate HTML asset bytes and headers', async () => {
    for (const href of [FIRST_HREF, SECOND_HREF]) {
      const response = await serveApp({ url: `app://fmg/${href}`, method: 'GET' }, browserRoot);
      expectResourceHeaders(response, 'text/css; charset=utf-8');
      expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(CSS_BYTES));
    }
    const html = await serveApp({ url: 'app://fmg/help/index.html', method: 'GET' }, browserRoot);
    expectResourceHeaders(html, 'text/html; charset=utf-8');
    expect(Array.from(new Uint8Array(await html.arrayBuffer()))).toEqual(
      Array.from(new TextEncoder().encode(INDEX_WITH_LOADERS)),
    );
  });

  it('DK1b preserves rejected origin and method statuses and malformed path errors', async () => {
    const requests = [
      { url: 'app://other/index.html', method: 'GET', status: 403 },
      { url: 'app://fmg/index.html', method: 'POST', status: 403 },
      { url: 'app://fmg/%E0%A4%A', method: 'GET', status: 400 },
    ];
    for (const { url, method, status } of requests) {
      const response = await serveApp({ url, method }, browserRoot);
      expect(response.status, `${method} ${url}`).toBe(status);
    }
  });
});
