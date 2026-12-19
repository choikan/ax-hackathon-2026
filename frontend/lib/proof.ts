import 'server-only';
import { createHash } from 'node:crypto';
import type { Access } from './access';

export const hashOf = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const scope = (a: Access) => hashOf(Buffer.from(a.actor)).slice(0, 24);
export const receiptFolder = (a: Access) => a.mode === 'demo' ? 'demo' : 'private-receipts/' + scope(a);
export function proofPath(a: Access, hash: string, ext: string) {
  return receiptFolder(a) + '/' + new Date().toISOString().slice(0, 7) + '/' + hash + '.' + ext;
}
export function validProof(a: Access, path: unknown, hash: unknown) {
  if (typeof path !== 'string' || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return false;
  const tail = path.slice(receiptFolder(a).length + 1);
  return path.startsWith(receiptFolder(a) + '/') && /^\d{4}-\d{2}\/[0-9a-f]{64}\.(jpg|png|webp|heic|heif)$/.test(tail)
    && tail.split('/')[1].split('.')[0] === hash;
}
export function isImage(buf: Buffer, ext: string) {
  if (ext === 'jpg') return buf.length > 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255;
  if (ext === 'png') return buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (ext === 'webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return buf.toString('ascii', 4, 8) === 'ftyp';
}
