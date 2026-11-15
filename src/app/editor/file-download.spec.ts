import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { FileDownload } from './file-download';

describe('FileDownload', () => {
  let service: FileDownload;
  let createUrl: MockInstance<typeof URL.createObjectURL>;
  let revokeUrl: MockInstance<typeof URL.revokeObjectURL>;
  let click: MockInstance<HTMLAnchorElement['click']>;
  let anchorsAtClick: { download: string | null; href: string | null; inDocument: boolean }[];
  const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');

  beforeEach(() => {
    service = TestBed.inject(FileDownload);
    anchorsAtClick = [];
    createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-url');
    revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      const anchor = document.querySelector('a[download]');
      anchorsAtClick.push({
        download: anchor?.getAttribute('download') ?? null,
        href: anchor?.getAttribute('href') ?? null,
        inDocument: anchor !== null,
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Put URL.createObjectURL back exactly as it was if a spec replaced it.
    if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate);
  });

  const settleTimers = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

  it('is provided in root as a stateless service', () => {
    expect(service).toBeInstanceOf(FileDownload);
    expect(TestBed.inject(FileDownload)).toBe(service);
  });

  it('creates an object URL for the blob it is given', () => {
    const blob = new Blob(['{}'], { type: 'application/json' });
    service.download(blob, 'map.json');
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(createUrl.mock.calls[0][0]).toBe(blob);
  });

  it('clicks a temporary anchor that points at the object URL and carries the file name', () => {
    service.download(new Blob(['x']), 'my-world.json');
    expect(click).toHaveBeenCalledTimes(1);
    expect(anchorsAtClick).toEqual([{ download: 'my-world.json', href: 'blob:test-url', inDocument: true }]);
  });

  it('removes the temporary anchor from the document after the click', () => {
    service.download(new Blob(['x']), 'my-world.png');
    expect(document.querySelector('a[download]')).toBeNull();
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.isConnected).toBe(false);
    expect(anchor.getAttribute('download')).toBe('my-world.png');
  });

  it('revokes the object URL it created', async () => {
    service.download(new Blob(['x']), 'a.json');
    await settleTimers();
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl.mock.calls[0][0]).toBe('blob:test-url');
  });

  it('can be called several times, each with its own file name', () => {
    service.download(new Blob(['1']), 'one.json');
    service.download(new Blob(['2']), 'two.png');
    expect(anchorsAtClick.map((a) => a.download)).toEqual(['one.json', 'two.png']);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('throws an Error and clicks nothing when createObjectURL throws', () => {
    createUrl.mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(() => service.download(new Blob(['x']), 'a.json')).toThrow(Error);
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('throws an Error when URL.createObjectURL is not a function', () => {
    Object.defineProperty(URL, 'createObjectURL', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(typeof URL.createObjectURL).toBe('undefined');
    expect(() => service.download(new Blob(['x']), 'a.json')).toThrow(Error);
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('works again once URL.createObjectURL is restored', () => {
    Object.defineProperty(URL, 'createObjectURL', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(() => service.download(new Blob(['x']), 'a.json')).toThrow(Error);
    if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate);
    createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:again');
    expect(() => service.download(new Blob(['x']), 'a.json')).not.toThrow();
    expect(createUrl).toHaveBeenCalledTimes(1);
  });
});
