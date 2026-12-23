// Substituto mínimo de expo-file-system (File/FileHandle) apoiado em node:fs, para testes.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toPath = (u: string) => (u.startsWith('file://') ? fileURLToPath(u) : u);

export class FileHandle {
  private pos = 0;
  constructor(private readonly fd: number) {}
  get offset() {
    return this.pos;
  }
  set offset(v: number | null) {
    this.pos = v ?? 0;
  }
  get size() {
    return fs.fstatSync(this.fd).size;
  }
  readBytes(length: number) {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(this.fd, buf, 0, length, this.pos);
    this.pos += n;
    return new Uint8Array(buf.buffer, buf.byteOffset, n).slice();
  }
  writeBytes(bytes: Uint8Array) {
    const n = fs.writeSync(this.fd, bytes, 0, bytes.length, this.pos);
    this.pos += n;
  }
  close() {
    fs.closeSync(this.fd);
  }
}

export class File {
  readonly uri: string;
  constructor(...parts: (string | File)[]) {
    const p = path.join(...parts.map((x) => (typeof x === 'string' ? toPath(x) : toPath(x.uri))));
    this.uri = pathToFileURL(p).href;
  }
  get path() {
    return toPath(this.uri);
  }
  get exists() {
    return fs.existsSync(this.path);
  }
  get size() {
    return this.exists ? fs.statSync(this.path).size : 0;
  }
  create(opts: { overwrite?: boolean } = {}) {
    if (this.exists && !opts.overwrite) throw new Error('exists');
    fs.writeFileSync(this.path, new Uint8Array(0));
  }
  open() {
    return new FileHandle(fs.openSync(this.path, 'r+'));
  }
  bytesSync() {
    return new Uint8Array(fs.readFileSync(this.path));
  }
  textSync() {
    return fs.readFileSync(this.path, 'utf8');
  }
  write(content: string | Uint8Array) {
    fs.writeFileSync(this.path, content);
  }
  delete() {
    fs.rmSync(this.path);
  }
}
