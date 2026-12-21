import { isRef } from '../bible/reference';
import { annotationsFrom, annotationKey } from '../bible/records';
import { initialReward, normalizeSettings, type Onboarding, type Settings } from '../lib/profile';
import { readMemory, makeCard, exercises, phraseLimit, type Exercise, type MemoryEvent, type MemoryState } from '../memory/model';
import { readProgress, validDay, type ProgressState } from '../progress/model';
import { fromSources } from '../progress/sources';
import { readResources, validPassage, type ResourceData } from '../resources/model';
import { initialDesign } from '../creator/model';
import type { SavedDesign } from '../creator/library';

export type Rows<T = unknown> = Record<string, T>;
export interface Core {
  profile: { settings: Settings | null; onboarding: Onboarding };
  bible: Rows;
  memory: MemoryState | null;
  memoryEvents: Rows<MemoryEvent>;
  progress: ProgressState | null;
  resources: ResourceData | null;
  resourceMedia: Rows<string>;
  rewards: Rows<string>;
}
export interface AudioBackup { positions: Rows<number>; volume?: number; speed?: number; cleanNarration?: boolean; autoNext?: boolean; muted?: boolean }
export interface Personal<Background = string> {
  core: Core;
  designs: Rows<SavedDesign>;
  backgrounds: Rows<Background>;
  audio: AudioBackup;
}
export interface Backup { format: 'stillbrook-backup'; version: 1; created: string; media: boolean; digest: string; payload: string }
export const backupLimit = 96 * 1024 * 1024;
export const keys = Object.keys;
const archiveRowLimit = 120_000;
const banned = new Set(['__proto__', 'constructor', 'prototype']);
const plain = (value: unknown): value is Rows => value !== null && typeof value === 'object' && !Array.isArray(value);
function requireThat(test: unknown, message = 'backup-invalid'): asserts test { if (!test) throw Error(message); }
const text = (data: unknown, limit = 200) => typeof data === 'string' && data.length <= limit;
const int = (data: unknown, min: number, max: number) => typeof data === 'number' && Number.isInteger(data) && data >= min && data <= max;
export const identifier = (data: unknown): data is string => typeof data === 'string' && /^[a-z0-9][a-z0-9._:~-]{0,179}$/i.test(data) && !banned.has(data);
const date = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
function dictionary(data: unknown): asserts data is Rows {
  requireThat(plain(data) && keys(data).length <= archiveRowLimit && keys(data).every(identifier));
}
export function stable(data: unknown): string {
  if (Array.isArray(data)) return '[' + data.map(stable).join(',') + ']';
  if (plain(data)) return '{' + keys(data).filter((key) => data[key] !== undefined).sort().map((key) => JSON.stringify(key) + ':' + stable(data[key])).join(',') + '}';
  return JSON.stringify(data) ?? 'null';
}
export async function checksum(data: BufferSource | string) {
  const bytes = await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data);
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export function toBase64(bytes: Uint8Array) {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) parts.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return btoa(parts.join(''));
}
export function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
export const empty = (): Personal => ({
  core: { profile: { settings: null, onboarding: 'pending' }, bible: {}, memory: null, memoryEvents: {}, progress: null, resources: null, resourceMedia: {}, rewards: {} },
  designs: {}, backgrounds: {}, audio: { positions: {} },
});

function verifyRows(data: unknown, test: (entry: Rows, key: string) => unknown) {
  dictionary(data);
  for (const [key, value] of Object.entries(data)) requireThat(plain(value) && test(value, key));
}
const list = (value: unknown, test: (x: unknown) => unknown, max = 5000) => Array.isArray(value) && value.length <= max && value.every(test);
const refs = (value: unknown) => list(value, validPassage);
const mediaString = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 23_000_000 && value.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(value);

export function audioBackup(input: unknown): AudioBackup {
  const value = plain(input) ? input : {};
  const positions = plain(value.positions) ? Object.fromEntries(Object.entries(value.positions).filter(([k, n]) => identifier(k) && typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 604800)) as Rows<number> : {};
  return {
    positions,
    volume: typeof value.volume === 'number' && value.volume >= 0 && value.volume <= 1 ? value.volume : undefined,
    speed: typeof value.speed === 'number' && [.75, 1, 1.15, 1.25, 1.5, 1.75, 2].includes(value.speed) ? value.speed : undefined,
    cleanNarration: typeof value.cleanNarration === 'boolean' ? value.cleanNarration : undefined,
    autoNext: typeof value.autoNext === 'boolean' ? value.autoNext : undefined,
    muted: typeof value.muted === 'boolean' ? value.muted : undefined,
  };
}

function validateMemory(value: unknown) {
  if (value == null) return;
  const state = readMemory(value);
  verifyRows(state.cards, (row, key) => row.id === key && validPassage(row.passage) && ['web', 'bsb', 'kjv', 'cuvs', 'cuvt'].includes(String(row.translation)) && date(row.addedAt) &&
    makeCard(row.passage, row.translation as MemoryState['cards'][string]['translation'], new Date(row.addedAt)).id === key);
  verifyRows(state.collections, (row, key) => row.id === key && text(row.name, 140) && list(row.cards, identifier, archiveRowLimit));
  verifyRows(state.schedules, (row) => row.algorithm === 'sm2-v1' && validDay(row.introducedDay) && validDay(row.due) && date(row.reviewedAt) &&
    int(row.attempts, 0, 2_000_000) && int(row.repetitions, 0, 2_000_000) && int(row.lapses, 0, 2_000_000) && int(row.interval, 0, 100000) &&
    typeof row.ease === 'number' && Number.isFinite(row.ease) && int(row.lastGrade, 1, 5) && int(row.recallPasses, 0, 2_000_000) &&
    (row.learnedAt === null || date(row.learnedAt)) && (row.masteredAt === null || date(row.masteredAt)));
  if (state.practiceEvidence) verifyRows(state.practiceEvidence, (row, key) => !!state.cards[key] &&
    date(row.at) && exercises.includes(row.lastExercise as Exercise) && typeof row.lastScore === 'number' &&
    row.lastScore >= 0 && row.lastScore <= 1 && list(row.misses, (n) => int(n, 0, 5), phraseLimit));
  requireThat(plain(state.sessions));
  for (const kind of ['guided', 'practice'] as const) {
    const session = state.sessions[kind];
    if (session === null) continue;
    requireThat(plain(session) && session.kind === kind && identifier(session.id) &&
      date(session.startedAt) && (session.completedAt === null || date(session.completedAt)) &&
      Array.isArray(session.queue) && int(session.index, 0, session.queue.length) &&
      ['flexible', 'standard', 'exact'].includes(session.strictness) && plain(session.draft) && typeof session.draft.typed === 'string' &&
      plain(session.draft.blanks) && list(session.draft.arrangement, (n) => int(n, 0, 1000), 1000) && int(session.draft.stage, 0, 1000) &&
      list(session.queue, (q) => plain(q) && plain(q.card) && identifier(q.card.id) && validPassage(q.card.passage) &&
        ['web', 'bsb', 'kjv', 'cuvs', 'cuvt'].includes(String(q.card.translation)) &&
        exercises.includes(q.exercise as Exercise) && (q.focus === undefined || int(q.focus, 0, phraseLimit - 1)) &&
        ['gentle', 'steady', 'challenge'].includes(String(q.difficulty)), kind === 'guided' ? 100 : archiveRowLimit));
  }
}

function validateResources(input: unknown) {
  if (input == null) return;
  const value = readResources(input);
  requireThat(list(value.favorites, identifier) && typeof value.lyricsSize === 'number');
  verifyRows(value.playlists, (row, key) => row.id === key && text(row.title, 180) && list(row.hymns, identifier));
  verifyRows(value.collections, (row, key) => row.id === key && text(row.title, 180) && refs(row.passages));
  verifyRows(value.enrollments, (row, key) => row.id === key && identifier(row.definition) && validDay(row.start) &&
    date(row.createdAt) && list(row.completed, (n) => int(n, 0, 5000)) && int(row.pauseDays, 0, 200000) &&
    (row.pausedOn === null || validDay(row.pausedOn)) && (!row.days || list(row.days, refs)));
  verifyRows(value.hymns, (row, key) => row.id === key && key.startsWith('personal-') &&
    text(row.title, 200) && text(row.author, 200) && ['en', 'zh-Hans', 'zh-Hant'].includes(String(row.language)) &&
    list(row.verses, (verse) => text(verse, 30000)) && row.source === undefined && row.midi === undefined && row.score === undefined &&
    (row.attachments === undefined || plain(row.attachments) && Object.entries(row.attachments).every(([kind, link]) =>
      plain(link) && text(link.name, 180) && (kind === 'score' || kind === 'audio') &&
      /^(?:application\/pdf|image\/(?:png|gif|jpeg)|audio\/(?:mpeg|ogg|wav|flac|mp4|midi))$/.test(String(link.type)))));
  const quiz = (row: Rows, key: string) => identifier(row.id) && list(row.items, identifier, 100) &&
    list(row.answers, (answer) => list(answer, (n) => int(n, 0, 100), 100), 100) && (row.day === undefined || row.day === key && validDay(key));
  verifyRows(value.daily, quiz);
  requireThat(value.practice === null || plain(value.practice) && quiz(value.practice, 'practice'));
  verifyRows(value.events, (row, key) => row.id === key && validDay(row.day) && date(row.at));
}

export function validate(input: unknown, includeMedia: boolean): Personal {
  requireThat(plain(input) && plain(input.core));
  const c = input.core;
  requireThat(plain(c.profile) && ['pending', 'skipped', 'complete'].includes(String(c.profile.onboarding)));
  dictionary(c.bible);
  for (const [key, value] of Object.entries(c.bible)) {
    requireThat(plain(value) && stable(value).length <= 65536);
    if (key === 'position') requireThat(isRef(value));
    else if (key.startsWith('annotation:')) {
      // The optional suffix identifies a second note for the same passage.
      const item = annotationsFrom({ [key]: value })[0];
      requireThat(item && key.split('~')[0] === annotationKey(item));
    } else if (key.startsWith('history:')) requireThat(isRef(value.ref) && date(value.at));
    else if (key.startsWith('manual:')) requireThat(date(value.at) && typeof value.read === 'boolean');
    else requireThat(key.startsWith('qualification:') || key.startsWith('listen:'));
  }
  validateMemory(c.memory);
  dictionary(c.memoryEvents);
  verifyRows(c.memoryEvents, (row, key) => row.id === key && row.schemaVersion === 1 && date(row.occurredAt) && validDay(row.localDay));
  validateResources(c.resources);
  dictionary(c.resourceMedia); dictionary(c.rewards);
  requireThat(Object.entries(c.rewards).every(([key, value]) => key === initialReward && typeof value === 'string' && Number.isFinite(Date.parse(value))));
  const progress = readProgress(c.progress);
  if (progress) {
    const source = fromSources({ chapters: c.bible, memory: Object.values(c.memoryEvents), resources: (c.resources as ResourceData | null)?.events });
    const byId = new Map(source.map((item) => [item.id, item]));
    requireThat(progress.started >= '1900-01-01' && progress.closedThrough >= '1899-12-30' && progress.closedThrough <= '2200-12-31' &&
      progress.highWaterMs >= 0 && progress.highWaterMs <= Date.parse('2201-01-01') && int(progress.offset, -840, 840) &&
      (progress.holdDay === null || validDay(progress.holdDay)));
    verifyRows(progress.activities, (row, key) => {
      const fact = byId.get(key);
      // Older reader builds replaced a chapter/day reading observation with a later one.
      return fact && row.at && date(row.at) && fact.day === row.day &&
        stable({ ...row, at: fact.at, streak: undefined }) === stable(fact) && typeof row.streak === 'boolean';
    });
    verifyRows(progress.freezes, (row, key) => row.id === key && validDay(row.day) &&
      (key === initialReward && int(row.units, 0, 1) || /^freeze:milestone:(7|30|100)$/.test(key) && int(row.units, 0, key.endsWith('100') ? 2 : 1) ||
       key === 'freeze:use:' + row.day && row.units === -1 || key === 'freeze:occasion:' + row.day && int(row.units, 0, 1)));
    verifyRows(progress.targets, (row, key) => validDay(key) && int(row.reading, 0, 100) && int(row.memory, 0, 100));
    dictionary(progress.withheld); dictionary(progress.reminders);
    requireThat(Object.values(progress.withheld).every((flag) => flag === true) && Object.values(progress.reminders).every((flag) => flag === true));
  }
  verifyRows(input.designs, (row, key) => row.id === key && text(row.name, 90) && int(row.at, 0, Number.MAX_SAFE_INTEGER) &&
    plain(row.design) && validPassage(row.design.passage) && identifier(row.design.background));
  requireThat(plain(input.audio) && plain(input.audio.positions));
  dictionary(input.backgrounds);
  requireThat((includeMedia || !keys(c.resourceMedia).length && !keys(input.backgrounds).length) &&
    Object.entries(c.resourceMedia).every(([key, value]) => /^personal-[a-z0-9-]+:(score|audio)$/.test(key) && mediaString(value)) &&
    Object.entries(input.backgrounds).every(([key, value]) => /^local-[a-f0-9]{64}$/.test(key) && mediaString(value)));
  const data = input as unknown as Personal;
  return {
    core: { ...data.core, profile: { onboarding: data.core.profile.onboarding, settings: c.profile.settings === null ? null : normalizeSettings(c.profile.settings) } },
    designs: Object.fromEntries(Object.entries(data.designs).map(([key, item]) => [key, { id: key, name: item.name, at: item.at, design: initialDesign(item.design) }])),
    backgrounds: data.backgrounds, audio: audioBackup(input.audio),
  };
}

export async function encodeBackup(value: Personal, media: boolean, created = new Date().toISOString()) {
  const payload = JSON.stringify(value);
  const archive: Backup = { format: 'stillbrook-backup', version: 1, created, media, payload, digest: await checksum(payload) };
  const blob = new Blob([JSON.stringify(archive)], { type: 'application/json' });
  requireThat(blob.size <= backupLimit, 'backup-size');
  return blob;
}

export async function inspectBackup(blob: Blob, exact = false) {
  requireThat(blob.size > 0 && blob.size <= backupLimit, 'backup-size');
  const archive: unknown = JSON.parse(await blob.text());
  requireThat(plain(archive) && archive.format === 'stillbrook-backup', 'backup-format');
  requireThat(archive.version === 1, 'backup-version');
  requireThat(date(archive.created) && typeof archive.media === 'boolean' && typeof archive.payload === 'string' &&
    await checksum(archive.payload) === archive.digest, 'backup-integrity');
  const raw: unknown = JSON.parse(archive.payload);
  const data = validate(raw, archive.media);
  for (const [id, item] of Object.entries(data.backgrounds)) {
    const bytes = fromBase64(item);
    requireThat(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && id === 'local-' + await checksum(bytes), 'backup-integrity');
  }
  return { created: archive.created, media: archive.media, version: archive.version, data: exact ? raw as Personal : data };
}
