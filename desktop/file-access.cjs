'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const PROJECT_LIMIT = 16 * 1024 * 1024;
const EXPORT_LIMIT = 128 * 1024 * 1024;
const EXPORT_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'zip', 'svg']);

function checkName(name, project) {
  if (typeof name !== 'string' || name.length > 240 ||
      !/^[^<>:"/\\|?*\x00-\x1f]+$/.test(name) || name !== path.basename(name) ||
      name === '.' || name === '..') throw new Error('invalid suggested filename');
  const extension = path.extname(name).slice(1).toLowerCase();
  if (project ? extension !== 'json' : !EXPORT_EXTENSIONS.has(extension)) {
    throw new Error('invalid file extension');
  }
  return extension;
}

function checkBytes(bytes, project) {
  if (!(bytes instanceof ArrayBuffer)) throw new Error('file bytes must be an ArrayBuffer');
  const limit = project ? PROJECT_LIMIT : EXPORT_LIMIT;
  if (bytes.byteLength > limit) throw new Error(`the desktop file limit is ${limit / 1024 / 1024} MiB`);
}

async function readProject(file) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('not a regular project file');
    if (stat.size > PROJECT_LIMIT) throw new Error('the file is larger than 16 MiB');
    const buffer = Buffer.alloc(PROJECT_LIMIT + 1);
    let size = 0;
    while (size < buffer.length) {
      const read = await handle.read(buffer, size, buffer.length - size, null);
      if (read.bytesRead === 0) break;
      size += read.bytesRead;
    }
    if (size > PROJECT_LIMIT) throw new Error('the file is larger than 16 MiB');
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + size);
  } finally { await handle.close(); }
}

async function atomicWrite(file, bytes) {
  const temporary = path.join(path.dirname(file), `.fmg-${randomUUID()}.tmp`);
  let created = false;
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    created = true;
    try {
      await handle.writeFile(Buffer.from(bytes));
      await handle.sync();
    } finally { await handle.close(); }
    await fs.rename(temporary, file);
    created = false;
  } finally {
    if (created) await fs.unlink(temporary);
  }
}

class ProjectFiles {
  constructor(dialog, window) {
    this.dialog = dialog;
    this.window = window;
    this.references = new Map();
    this.disposed = false;
  }

  grant(file) {
    if (this.disposed) throw new Error('the window is closed');
    if (this.references.size >= 32) throw new Error('too many pending project files');
    const ref = randomUUID();
    this.references.set(ref, file);
    return ref;
  }

  release(ref) {
    if (typeof ref !== 'string' || ref.length > 100) throw new Error('invalid project reference');
    this.references.delete(ref);
  }

  dispose() {
    this.disposed = true;
    this.references.clear();
  }

  async open() {
    const result = await this.dialog.showOpenDialog(this.window, {
      properties: ['openFile'], filters: [{ name: 'Map projects', extensions: ['json'] }],
    });
    if (result.canceled) return { status: 'cancelled' };
    const file = result.filePaths[0];
    if (typeof file !== 'string' || path.extname(file).toLowerCase() !== '.json') {
      throw new Error('choose a JSON project file');
    }
    let bytes;
    try { bytes = await readProject(file); }
    catch (error) {
      if (error.message === 'the file is larger than 16 MiB') throw error;
      throw new Error('the file could not be read');
    }
    return { status: 'opened', file: this.grant(file), bytes };
  }

  async write(bytes, name, reference, project) {
    checkBytes(bytes, project);
    const extension = checkName(name, project);
    if (reference !== undefined && (!project || typeof reference !== 'string' ||
        !this.references.has(reference))) throw new Error('invalid project reference');
    let file = reference === undefined ? undefined : this.references.get(reference);
    if (!file) {
      const result = await this.dialog.showSaveDialog(this.window, {
        defaultPath: name, filters: [{ name: project ? 'Map projects' : 'Map export', extensions: [extension] }],
      });
      if (result.canceled || !result.filePath) return { status: 'cancelled' };
      file = result.filePath;
    }
    if (this.disposed || (reference !== undefined && this.references.get(reference) !== file)) {
      throw new Error('the project reference has expired');
    }
    if (project && reference === undefined && this.references.size >= 32) {
      throw new Error('too many pending project files');
    }
    try { await atomicWrite(file, bytes); }
    catch { throw new Error('the file could not be written'); }
    return project ? { status: 'saved', file: reference ?? this.grant(file) } : { status: 'saved' };
  }
}

module.exports = { ProjectFiles, PROJECT_LIMIT, EXPORT_LIMIT, checkName, checkBytes, readProject, atomicWrite };
