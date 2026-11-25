/// <reference types="node" />

import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const packagedApp = process.env['N1_PACKAGED_APP'];
const execute = promisify(execFile);
const packagedFaces = [
  ['uncial-antiqua', 'uncialantiqua/UncialAntiqua-Regular.ttf'],
  ['medieval-sharp', 'medievalsharp/MedievalSharp.ttf'],
  ['im-fell-dw-pica', 'imfelldwpica/IMFePIrm28P.ttf'],
  ['cinzel-decorative', 'cinzeldecorative/CinzelDecorative-Regular.ttf'],
  ['cinzel-decorative', 'cinzeldecorative/CinzelDecorative-Bold.ttf'],
  ['pirata-one', 'pirataone/PirataOne-Regular.ttf'],
  ['almendra', 'almendra/Almendra-Regular.ttf'],
  ['almendra', 'almendra/Almendra-Bold.ttf'],
  ['almendra', 'almendra/Almendra-Italic.ttf'],
] as const;

const { serveApp } = createRequire(resolve(process.cwd(), 'package.json'))(
  './desktop/app-protocol.cjs',
) as {
  serveApp(
    request: { url: string; method: string },
    root: string,
  ): Promise<Response>;
};

describe('N1 local desktop font asset smoke', () => {
  it('N1 serves all nine shipped faces from the local desktop origin as unchanged TTF bytes', async () => {
    const paths = [
      'uncialantiqua/UncialAntiqua-Regular.ttf',
      'medievalsharp/MedievalSharp.ttf',
      'imfelldwpica/IMFePIrm28P.ttf',
      'cinzeldecorative/CinzelDecorative-Regular.ttf',
      'cinzeldecorative/CinzelDecorative-Bold.ttf',
      'pirataone/PirataOne-Regular.ttf',
      'almendra/Almendra-Regular.ttf',
      'almendra/Almendra-Bold.ttf',
      'almendra/Almendra-Italic.ttf',
    ];
    for (const path of paths) {
      const response = await serveApp(
        { url: `app://fmg/fonts/${path}`, method: 'GET' },
        resolve('public'),
      );
      expect(response.status, path).toBe(200);
      expect(response.headers.get('content-type'), path).toBe('font/ttf');
      expect(response.headers.get('content-security-policy')).toContain(
        "font-src 'self' data:",
      );
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(Array.from(bytes), path).toEqual(
        Array.from(await readFile(resolve('public/fonts', path))),
      );
    }
  });

  // Opt in with an actual electron-builder .app, not electron . or a source directory.
  describe.skipIf(!packagedApp)('packaged renderer smoke', () => {
    it('N1 packaged Electron renders all six fantasy families offline without local fonts', async () => {
      const [major, minor] = process.versions.node.split('.').map(Number);
      expect(
        major > 22 || (major === 22 && minor >= 12),
        'use Node >=22.12 for the packaged smoke',
      ).toBe(true);
      const app = await realpath(resolve(packagedApp!));
      const executable = join(app, 'Contents/MacOS', basename(app, '.app'));
      await stat(join(app, 'Contents/Resources/app.asar'));
      expect((await stat(executable)).isFile()).toBe(true);
      const assets = await Promise.all(
        packagedFaces.map(async ([id, path]) => ({
          id,
          path,
          digest: createHash('sha256')
            .update(await readFile(resolve('public/fonts', path)))
            .digest('hex'),
        })),
      );
      const work = await mkdtemp(join(tmpdir(), 'fmg-n1-packaged-'));
      const env = { ...process.env };
      delete env['ELECTRON_RUN_AS_NODE'];
      const child = spawn(
        executable,
        [
          '--remote-debugging-address=127.0.0.1',
          '--remote-debugging-port=0',
          `--user-data-dir=${join(work, 'profile')}`,
          '--proxy-server=http://127.0.0.1:9',
          '--proxy-bypass-list=<-loopback>',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
        ],
        { env, stdio: 'pipe' },
      );
      const exited = new Promise<void>((done) =>
        child.once('close', () => done()),
      );
      let attached = false;
      const cli = async (...args: string[]): Promise<string> => {
        const { stdout } = await execute(
          process.env['N1_PLAYWRIGHT_CLI'] || 'playwright-cli',
          [`-s=n1-packaged-${process.pid}`, '--raw', ...args],
          { cwd: work, env, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 },
        ).catch((error: Error & { stdout?: string; stderr?: string }) => {
          throw new Error(
            `packaged browser automation failed: ${error.stdout || error.stderr || error.message}`,
          );
        });
        return stdout;
      };
      try {
        const endpoint = await new Promise<string>((done, fail) => {
          const timer = setTimeout(
            () =>
              fail(
                new Error(
                  'packaged Electron did not expose its local debugger',
                ),
              ),
            30_000,
          );
          const finish = (error?: Error, url?: string): void => {
            clearTimeout(timer);
            child.stderr.off('data', onData);
            child.off('error', onError);
            child.off('exit', onExit);
            if (error) fail(error);
            else done(url!);
          };
          let output = '';
          const onData = (chunk: Buffer): void => {
            output = (output + chunk.toString()).slice(-8192);
            const port =
              /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(
                output,
              )?.[1];
            if (port) finish(undefined, `http://127.0.0.1:${port}`);
          };
          const onError = (error: Error): void => finish(error);
          const onExit = (): void =>
            finish(
              new Error(
                'packaged Electron exited before its renderer was available',
              ),
            );
          child.stderr.on('data', onData);
          child.once('error', onError);
          child.once('exit', onExit);
        });
        await cli('attach', `--cdp=${endpoint}`);
        attached = true;
        const output = await cli(
          'run-code',
          `async page => {
        const assets = ${JSON.stringify(assets)};
        const external = [];
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await page.context().route('**/*', route => {
          const url = route.request().url();
          if (/^(app:\\/\\/fmg\\/|data:|blob:)/.test(url)) return route.continue();
          external.push(url);
          return route.abort('internetdisconnected');
        });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        await cdp.send('CSS.setLocalFontsEnabled', { enabled: false });
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await page.addInitScript(() => {
          window.__n1Draws = [];
          const fill = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
            const watch = String(text).startsWith('N1 packaged ') && this.canvas.isConnected;
            const before = watch ? this.getImageData(0, 0, this.canvas.width, this.canvas.height).data : null;
            const result = fill.call(this, text, ...args);
            const ready = watch && Array.from(document.fonts).some(face =>
              face.status === 'loaded' && this.font.includes(face.family.replace(/^["']|["']$/g, '')));
            if (ready) {
              const after = this.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
              if (after.some((value, i) => value !== before[i])) {
                window.__n1Draws.push({ text: String(text), font: this.font });
              }
            }
            return result;
          };
        });
        await page.reload();
        await page.getByRole('button', { name: 'Add label', exact: true }).waitFor();
        if (!page.url().startsWith('app://fmg/')) throw new Error('not the packaged app origin');
        const decoded = await page.evaluate(async assets => {
          const results = [];
          for (let i = 0; i < assets.length; i++) {
            const asset = assets[i];
            const response = await fetch('app://fmg/fonts/' + asset.path);
            if (!response.ok) throw new Error('packaged asset unreadable: ' + asset.path);
            const bytes = await response.arrayBuffer();
            const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
              b => b.toString(16).padStart(2, '0')).join('');
            if (hash !== asset.digest) throw new Error('packaged asset differs: ' + asset.path);
            const family = 'N1 packaged reference ' + i;
            const face = await new FontFace(family, bytes).load();
            document.fonts.add(face);
            results.push({ id: asset.id, family, status: face.status });
          }
          return results;
        }, assets);
        if (decoded.some(face => face.status !== 'loaded')) throw new Error('packaged font decoding failed');
        await page.getByRole('button', { name: 'Add label', exact: true }).dispatchEvent('click');
        const select = page.getByLabel('Font', { exact: true });
        await select.waitFor();
        const families = [...new Set(assets.map(asset => asset.id))];
        const choices = await select.locator('option').evaluateAll(options => options.map(o => o.value));
        for (const id of families) {
          if (!choices.includes(id)) throw new Error('missing packaged fantasy choice: ' + id);
        }
        await page.getByLabel('Size', { exact: true }).fill('48');
        await page.getByLabel('Size', { exact: true }).dispatchEvent('change');
        await page.getByLabel('Bold', { exact: true }).uncheck();
        await page.getByLabel('Italic', { exact: true }).uncheck();
        for (const id of families) {
          await select.selectOption(id);
          const family = await select.locator('option:checked').evaluate(o => o.style.fontFamily);
          const alias = family.split(',')[0].trim().replace(/^["']|["']$/g, '');
          if (!alias) throw new Error('no app font family for ' + id);
          const text = 'N1 packaged ' + id;
          await page.getByLabel('Label text', { exact: true }).fill(text);
          await page.getByLabel('Label text', { exact: true }).press('Enter');
          const canvas = page.locator('app-map-canvas .konvajs-content');
          const box = await canvas.boundingBox();
          if (!box || box.width <= 0 || box.height <= 0) throw new Error('no visible map canvas');
          await canvas.dispatchEvent('pointerdown', {
            pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1,
            clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
          });
          await canvas.dispatchEvent('pointerup', {
            pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0,
            clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
          });
          await page.waitForFunction(({ text, alias }) => window.__n1Draws.some(draw =>
            draw.text === text && draw.font.includes(alias)), { text, alias });
          const reference = decoded.find(face => face.id === id).family;
          await page.evaluate(({ text, alias, reference }) => {
            const draw = window.__n1Draws.find(draw => draw.text === text && draw.font.includes(alias));
            const raster = font => {
              const canvas = document.createElement('canvas');
              canvas.width = 1200;
              canvas.height = 120;
              const ctx = canvas.getContext('2d');
              ctx.font = font;
              ctx.fillText(text, 20, 80);
              return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            };
            const actual = raster(draw.font);
            const expected = raster('48px "' + reference + '"');
            if (!expected.some(value => value !== 0)) throw new Error('reference font rendered no ink');
            if (actual.some((value, i) => value !== expected[i])) {
              throw new Error('editor did not draw the packaged face for ' + text);
            }
          }, { text, alias, reference });
        }
        if (external.length) throw new Error('external request attempted: ' + external.join(', '));
        if (pageErrors.length) throw new Error(pageErrors.join('; '));
        return 'N1_PACKAGED_FONTS_OK';
      }`,
        );
        expect(
          output,
          'packaged renderer must decode and visibly draw every bundled family offline',
        ).toContain('N1_PACKAGED_FONTS_OK');
      } finally {
        try {
          if (attached) await cli('detach');
        } finally {
          child.kill('SIGTERM');
          const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
          await exited;
          clearTimeout(timer);
          await rm(work, { recursive: true, force: true });
        }
      }
    }, 180_000);
  });
});
