// Read-only public projection: do not write, settle, reorder or recalculate records.
import { createHash } from 'node:crypto';

export const MAX_SOURCE_BYTES = 32 * 1024 * 1024;
export const MAX_RESPONSE_BYTES = 3_800_000;
export const MAX_PAGE = 500;

export class HistoryError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
const fail = (code, status) => { throw new HistoryError(code, status); };

export async function readHistory(response, byteLimit = MAX_SOURCE_BYTES) {
  if (!response.body) fail('HISTORY_BODY_MISSING', 502);
  const reader = response.body.getReader();
  let size = 0;
  const parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > byteLimit) fail('HISTORY_SOURCE_TOO_LARGE', 503);
      parts.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const raw = Buffer.concat(parts);
  let data;
  try { data = JSON.parse(raw.toString('utf8')); }
  catch { fail('HISTORY_INVALID_JSON', 502); }
  if (!data || data.schema !== 'wisetoto-public-history-v1' ||
      !Array.isArray(data.records) || !Number.isFinite(Date.parse(data.publishedAt)) ||
      data.counts?.total !== data.records.length) fail('HISTORY_INVALID_SCHEMA_OR_COUNT', 502);
  const ids = new Set();
  for (const record of data.records) {
    if (typeof record?.id !== 'string' || !record.id.trim() || ids.has(record.id))
      fail('HISTORY_INVALID_OR_DUPLICATE_ID', 502);
    ids.add(record.id);
  }
  return { data, snapshot: createHash('sha256').update(raw).digest('hex') };
}
export function parsePage(params) {
  const names = ['offset', 'limit', 'snapshot', 'view', 'section'];
  for (const name of names) if (params.getAll(name).length > 1) fail('INVALID_PAGINATION', 400);
  if (!names.some(k => params.has(k))) return null;
  const parse = (key, fallback, min, max) => {
    if (!params.has(key)) return fallback;
    const s = params.get(key);
    if (!/^(0|[1-9][0-9]{0,9})$/.test(s)) fail('INVALID_PAGINATION', 400);
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < min || n > max) fail('INVALID_PAGINATION', 400);
    return n;
  };
  const offset = parse('offset', 0, 0, 1_000_000_000);
  const limit = parse('limit', 100, 1, MAX_PAGE);
  const snapshot = params.get('snapshot');
  if ((offset > 0 && !snapshot) || (snapshot !== null && !/^[a-f0-9]{64}$/.test(snapshot)))
    fail('SNAPSHOT_REQUIRED_OR_INVALID', 400);
  const view = params.get('view'), section = params.get('section');
  if (view === null && section === null) return { offset, limit, snapshot };
  if (view !== 'compact-v1' || !['records','locks'].includes(section) ||
      (section === 'locks' && !snapshot)) fail('INVALID_PAGINATION', 400);
  return { offset, limit, snapshot, view, section };
}
// Full legacy response is preserved while it fits. A partial page is never silently presented as full.
export function makeHistoryResponse(history, scanHealth, page, byteLimit = MAX_RESPONSE_BYTES) {
  const { data, snapshot } = history;
  const total = data.records.length;
  if (page?.view === 'compact-v1') return makeCompactPage(history, page, byteLimit);
  if (page?.snapshot && page.snapshot !== snapshot) fail('HISTORY_SNAPSHOT_CHANGED_RESTART', 409);
  if (page && page.offset > total) fail('OFFSET_OUT_OF_RANGE', 416);
  const make = (records, pagination) => {
    const body = { ok:true, data:{ ...data, records, scanHealth, ...(pagination ? {pagination} : {}) } };
    const json = JSON.stringify(body);
    return { body, json, bytes: Buffer.byteLength(json, 'utf8') };
  };
  if (!page) {
    const full = make(data.records, null);
    if (full.bytes > byteLimit) fail('HISTORY_PAGINATION_REQUIRED', 413);
    return full;
  }
  // Retain immutable global counts and commitments on every page. Reduce page size by actual
  // serialized byte budget when a large page would hit the free Vercel response ceiling.
  let end = Math.min(total, page.offset + page.limit);
  for (;;) {
    const records = data.records.slice(page.offset, end);
    const pagination = { snapshot, total, offset:page.offset, limit:page.limit,
      returned:records.length, nextOffset:end < total ? end : null,
      countsScope:'ALL_RECORDS', publishedAt:data.publishedAt };
    const result = make(records, pagination);
    if (result.bytes <= byteLimit) return result;
    if (end <= page.offset + 1) fail('HISTORY_PAGE_OR_METADATA_TOO_LARGE', 413);
    end = page.offset + Math.floor((end-page.offset)/2);
  }
}

// Opt-in transport, leaving full/legacy paging unchanged. Records and the growing
// frozen-lock array have independent bounded pages bound to the same source hash.
// Global metadata is sent exactly once (records offset 0). No recomputation/truncation.
function makeCompactPage({data,snapshot}, page, byteLimit) {
  if (page.snapshot && page.snapshot !== snapshot) fail('HISTORY_SNAPSHOT_CHANGED_RESTART', 409);
  const {records,officialHandicapCommitments,...meta} = data;
  const hasLocks = Object.prototype.hasOwnProperty.call(data,'officialHandicapCommitments');
  if (hasLocks && (!officialHandicapCommitments || !Array.isArray(officialHandicapCommitments.locks)))
    fail('HISTORY_INVALID_COMMITMENTS', 502);
  const locks = hasLocks ? officialHandicapCommitments.locks : [];
  const lockIds = new Set();
  for (const lock of locks) {
    if (typeof lock?.id !== 'string' || !lock.id.trim() || lockIds.has(lock.id))
      fail('HISTORY_INVALID_OR_DUPLICATE_LOCK', 502);
    lockIds.add(lock.id);
  }
  const isRecords = page.section === 'records';
  const rows = isRecords ? records : locks;
  if (page.offset > rows.length) fail('OFFSET_OUT_OF_RANGE',416);
  const first = isRecords && page.offset === 0;
  const identity = {schema:data.schema,publishedAt:data.publishedAt};
  let end = Math.min(rows.length,page.offset+page.limit);
  for (;;) {
    const slice=rows.slice(page.offset,end);
    const pagination={format:'compact-v1',section:page.section,snapshot,
      recordTotal:records.length,lockTotal:locks.length,total:rows.length,
      offset:page.offset,limit:page.limit,returned:slice.length,
      nextOffset:end<rows.length?end:null,countsScope:'ALL_RECORDS',publishedAt:data.publishedAt};
    const projection=first ? {...meta,...(hasLocks ? {officialHandicapCommitments:{...officialHandicapCommitments,locks:[]}} : {})} : identity;
    const body={ok:true,data:{...projection,records:isRecords?slice:[],
      ...(isRecords?{}:{officialHandicapCommitments:{locks:slice}}),pagination}};
    const json=JSON.stringify(body),bytes=Buffer.byteLength(json,'utf8');
    if (bytes<=byteLimit) return {body,json,bytes};
    if (end<=page.offset+1) fail('HISTORY_PAGE_OR_METADATA_TOO_LARGE',413);
    end=page.offset+Math.floor((end-page.offset)/2);
  }
}
