import { TestBed } from '@angular/core/testing';
import {
  DesktopBridge, type DesktopApi, type DesktopFileRef, type DesktopWriteResult,
} from './desktop-bridge';
import { MAX_PROJECT_FILE_BYTES } from '../map/project-file';

describe('DK1 optional desktop bridge contract', () => {
  const file = 'dialog-issued-project' as DesktopFileRef;

  function install() {
    const api = {
      openProject: vi.fn<() => Promise<unknown>>(async () =>
        ({ status: 'opened', file, bytes: new TextEncoder().encode('{}').buffer })),
      writeProject: vi.fn<(_bytes: ArrayBuffer, _name: string, _file?: DesktopFileRef) => Promise<unknown>>(async () =>
        ({ status: 'saved', file })),
      writeExport: vi.fn(async (_bytes: ArrayBuffer, _name: string) => ({ status: 'saved' })),
      releaseFile: vi.fn(),
      onMenuCommand: vi.fn((_listener: (command: string) => void) => vi.fn()),
      onCloseRequest: vi.fn((_listener: (id: string) => void) => vi.fn()),
      editText: vi.fn(),
      setDocumentState: vi.fn(),
      ready: vi.fn(),
      requestCloseDecision: vi.fn(async () => 'cancel'),
      completeClose: vi.fn(),
    };
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    return { api, bridge: TestBed.inject(DesktopBridge) };
  }

  function readableBlob(size: number) {
    const blob = new Blob(['bytes']);
    const read = vi.fn(async () => new ArrayBuffer(size));
    Object.defineProperties(blob, {
      size: { value: size },
      arrayBuffer: { value: read },
    });
    return { blob, read };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('DK1 bridge is unavailable without the optional preload API', () => {
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    expect(TestBed.inject(DesktopBridge).available).toBe(false);
  });

  it('DK1 bridge delivers project bytes and opaque references and preserves native cancellation and rejection', async () => {
    const { api, bridge } = install();
    expect(bridge.available).toBe(true);
    const opened = await bridge.openProject();
    if (!opened || opened.status !== 'opened') throw new Error('DK1 native project was not returned');
    expect(opened.file).toBe(file);
    expect(opened.blob).toBeInstanceOf(Blob);
    expect(opened.blob.size).toBe(new TextEncoder().encode('{}').byteLength);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('DK1 opened Blob could not be read'));
      reader.readAsText(opened.blob);
    });
    expect(text).toBe('{}');
    const payload = new Uint8Array([0, 127, 128, 254, 255]);
    const { blob, read } = readableBlob(payload.byteLength);
    read.mockResolvedValue(payload.buffer);
    expect(await bridge.writeProject(blob, 'north.json', file)).toEqual({ status: 'saved', file });
    expect(api.writeProject).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'north.json', file);
    expect(new Uint8Array(api.writeProject.mock.calls[0][0])).toEqual(payload);
    expect(await bridge.writeExport(blob, 'north.png')).toEqual({ status: 'saved' });
    expect(api.writeExport).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'north.png');
    expect(new Uint8Array(api.writeExport.mock.calls[0][0])).toEqual(payload);
    const cancelled: DesktopWriteResult = { status: 'cancelled' };
    api.writeProject.mockResolvedValueOnce(cancelled);
    expect(await bridge.writeProject(blob, 'north.json')).toEqual(cancelled);
    api.openProject.mockResolvedValueOnce({ status: 'cancelled' });
    expect(await bridge.openProject()).toEqual({ status: 'cancelled' });
    api.openProject.mockRejectedValueOnce(new Error('file could not be read'));
    await expect(bridge.openProject()).rejects.toThrow('file could not be read');
    api.writeExport.mockRejectedValueOnce(new Error('disk unavailable'));
    await expect(bridge.writeExport(blob, 'north.png')).rejects.toThrow('disk unavailable');
    bridge.releaseFile(file);
    expect(api.releaseFile).toHaveBeenCalledWith(file);
  });

  it('DK1 bridge forwards only named events and exposes listener cleanup', () => {
    const { api, bridge } = install();
    const menu = vi.fn(), close = vi.fn();
    const offMenu = bridge.onMenuCommand(menu);
    const offClose = bridge.onCloseRequest(close);
    api.onMenuCommand.mock.calls[0][0]('save');
    api.onCloseRequest.mock.calls[0][0]('close-1');
    expect(menu).toHaveBeenCalledWith('save');
    expect(close).toHaveBeenCalledWith('close-1');
    offMenu();
    offClose();
    expect(api.onMenuCommand.mock.results[0].value).toHaveBeenCalledTimes(1);
    expect(api.onCloseRequest.mock.results[0].value).toHaveBeenCalledTimes(1);
  });

  it('DK1 bridge enforces project and export byte limits before reading oversized payloads', async () => {
    const { api, bridge } = install();
    const exportLimit = 128 * 1024 * 1024;
    for (const [limit, name, deliver, native] of [
      [MAX_PROJECT_FILE_BYTES, 'world.json',
        (blob: Blob, name: string) => bridge.writeProject(blob, name), api.writeProject],
      [exportLimit, 'world.zip',
        (blob: Blob, name: string) => bridge.writeExport(blob, name), api.writeExport],
    ] as const) {
      const exact = readableBlob(limit);
      expect((await deliver(exact.blob, name)).status).toBe('saved');
      expect(exact.read).toHaveBeenCalledTimes(1);
      const calls = native.mock.calls.length;
      const over = readableBlob(limit + 1);
      await expect(deliver(over.blob, name)).rejects.toThrow(/limit|MiB|large/i);
      expect(over.read).not.toHaveBeenCalled();
      expect(native.mock.calls.length).toBe(calls);
    }
  });
});
