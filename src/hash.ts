import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import sha3 from 'js-sha3';

const keccak256 = (sha3 as any).keccak256 as (data: Buffer | string) => string;

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function keccak256Hex(data: Buffer | string): string {
  return '0x' + keccak256(data);
}

export function chainHash(previous: string, current: string): string {
  const base = previous || '0'.repeat(64);
  return sha256Hex(`${base}:${current}`);
}

export interface Chunk {
  buffer: Buffer;
  start: number;
  end: number;
  inode: number;
  size: number;
}

export function readChunk(
  filePath: string,
  offset: number,
  maxBytes: number,
  expectedInode?: number,
): Chunk {
  const stat = statSync(filePath);
  let start = offset;
  if (expectedInode && stat.ino !== expectedInode) start = 0;
  if (stat.size < start) start = 0;
  const length = Math.min(maxBytes, stat.size - start);
  if (length <= 0) {
    return { buffer: Buffer.alloc(0), start, end: start, inode: stat.ino, size: stat.size };
  }
  const buffer = Buffer.alloc(length);
  const fd = openSync(filePath, 'r');
  try {
    const bytes = readSync(fd, buffer, 0, length, start);
    return {
      buffer: buffer.subarray(0, bytes),
      start,
      end: start + bytes,
      inode: stat.ino,
      size: stat.size,
    };
  } finally {
    closeSync(fd);
  }
}
