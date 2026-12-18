import { publicPhotoUrl } from "./format";
import {
  driveCopy,
  driveCreate,
  driveDownload,
  driveGet,
  driveList,
  driveListAll,
  driveUpdateMedia,
  driveUpload,
  type Fetcher,
} from "./google-rest";
import { ensureCopiedPhotoPreview, relocatePhotoPreviews, sharePhotoReaders } from "./photo-access";
import {
  APP_MARKER,
  EVIDENCE_FOLDER_NAME,
  PHOTO_FOLDER_NAME,
  REPORT_FOLDER_LEGACY,
  REPORT_FOLDER_NAME,
  type Checklist,
  type Connection,
  type Fault,
  type LegalItem,
  type SchoolSnapshot,
} from "./types";

type Api = { token: string; fetchImpl?: Fetcher };

const FOLDER = "application/vnd.google-apps.folder";
const COPY_MAP_NAME = "사진복사기록.json";

export type CopyFailure = {
  sourceId: string;
  name: string;
  url: string;
  reason: string;
};

export type CopyOptions = {
  onProgress?: (text: string) => void;
  requestFolderAccess?: () => Promise<string[]>;
  /** 복사본을 볼 관리자 계정. 링크 공개는 하지 않습니다. */
  readers?: string[];
};

export type CopyMap = {
  sourceSpreadsheetId: string;
  sourceRootId: string;
  copied: Record<string, { id: string; url: string; name: string }>;
};

type Copied = { id: string; url: string; name: string };

type Job = {
  key: string;
  sourceId: string;
  url: string;
  name: string;
  dest: "photos" | "evidence" | "report";
  evidenceItem?: string;
};

export function grantedRetryId(job: { sourceId: string; name: string }, files: { id?: string; name?: string }[], taken?: Set<string>) {
  const free = (id?: string) => Boolean(id) && !taken?.has(id || "");
  const same = files.find((file) => free(file.id) && file.id === job.sourceId);
  if (same?.id) return same.id;
  const named = files.find((file) => free(file.id) && file.name && file.name === job.name);
  if (named?.id) return named.id;
  const legacy = job.name.match(/^(.*)-(전|후)\.jpg$/);
  if (!legacy) return "";
  const place = legacy[1].replace(/[\\/:*?"<>|]/g, "").slice(0, 20);
  const hits = files
    .filter((file) => {
      if (!free(file.id) || !file.name) return false;
      const match = file.name.match(/^(.+)-\d{4}-\d{2}-\d{2}-\d+\.jpg$/);
      return match?.[1] === place;
    })
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  if (!hits.length) return "";
  return (legacy[2] === "후" ? hits[hits.length - 1] : hits[0])?.id || "";
}

export function driveIdFromUrl(url: string) {
  const folder = url.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folder) return folder[1];
  const file = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (file) return file[1];
  const id = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return id?.[1] || "";
}

export function copyProgressText(done: number, total: number) {
  return `사진 복사 중 ${done}/${total}`;
}

export function applyCopiedChecklists(rows: Checklist[], map: CopyMap): Checklist[] {
  return rows.map((row) => ({
    ...row,
    answers: row.answers.map((answer) => ({
      ...answer,
      photos: answer.photos.map((photo) => {
        const copied = [photo.id, photo.url, driveIdFromUrl(photo.url)]
          .map((key) => (key ? map.copied[key] : undefined))
          .find((item) => item);
        if (!copied) return photo;
        return { id: copied.id, url: copied.url };
      }),
    })),
  }));
}

export function applyCopiedFiles(records: Fault[], legal: LegalItem[], map: CopyMap, folderByItem: Map<string, string>) {
  const nextRecords = records.map((record) => {
    const next = { ...record };
    for (const slot of ["before", "after"] as const) {
      const idKey = slot === "before" ? "beforeId" : "afterId";
      const urlKey = slot === "before" ? "beforeUrl" : "afterUrl";
      const copied = [next[idKey], next[urlKey], driveIdFromUrl(next[urlKey])]
        .map((key) => (key ? map.copied[key] : undefined))
        .find((item) => item);
      if (!copied) continue;
      next[idKey] = copied.id;
      next[urlKey] = copied.url;
    }
    return next;
  });
  const nextLegal = legal.map((item) => {
    const folderId = folderByItem.get(item.name);
    if (!folderId) return item;
    return { ...item, evidence: `https://drive.google.com/drive/folders/${folderId}` };
  });
  return { records: nextRecords, legal: nextLegal };
}

function fetchOf(api: Api): Fetcher {
  return api.fetchImpl ?? fetch;
}

function fileUrl(id: string, name: string) {
  if (/\.pdf$/i.test(name)) return `https://drive.google.com/file/d/${id}/view`;
  return publicPhotoUrl(id);
}

function emptyMap(sourceSpreadsheetId: string, sourceRootId: string): CopyMap {
  return { sourceSpreadsheetId, sourceRootId, copied: {} };
}

async function ensureFolder(api: Api, parentId: string, name: string) {
  const safe = name.replace(/'/g, "").replace(/[\\/]/g, "·").slice(0, 80) || "항목";
  const listed = await driveList(
    fetchOf(api),
    api.token,
    `name = '${safe}' and '${parentId}' in parents and mimeType = '${FOLDER}' and trashed = false`,
  );
  const found = listed.files?.find((file) => file.name === safe);
  if (found?.id) return found.id;
  const created = await driveCreate(fetchOf(api), api.token, {
    name: safe,
    mimeType: FOLDER,
    parents: [parentId],
    appProperties: { app: APP_MARKER, role: "subfolder" },
  });
  return created.id;
}

async function loadMap(api: Api, rootId: string, sourceSpreadsheetId: string, sourceRootId: string) {
  const listed = await driveListAll(
    fetchOf(api),
    api.token,
    `name = '${COPY_MAP_NAME}' and '${rootId}' in parents and trashed = false`,
  );
  const file = listed.find((item) => item.appProperties?.role === "copy-map") || listed[0];
  if (!file?.id) return { map: emptyMap(sourceSpreadsheetId, sourceRootId), fileId: "" };
  try {
    const blob = await driveDownload(fetchOf(api), api.token, file.id);
    const parsed = JSON.parse(await blob.text()) as CopyMap;
    return {
      map: {
        sourceSpreadsheetId: parsed.sourceSpreadsheetId || sourceSpreadsheetId,
        sourceRootId: parsed.sourceRootId || sourceRootId,
        copied: parsed.copied || {},
      },
      fileId: file.id,
    };
  } catch {
    return { map: emptyMap(sourceSpreadsheetId, sourceRootId), fileId: file.id };
  }
}

async function saveMap(api: Api, rootId: string, map: CopyMap, fileId: string) {
  const bytes = new Blob([JSON.stringify(map)], { type: "application/json" });
  if (fileId) {
    await driveUpdateMedia(fetchOf(api), api.token, fileId, bytes);
    return fileId;
  }
  const created = await driveUpload(
    fetchOf(api),
    api.token,
    {
      name: COPY_MAP_NAME,
      parents: [rootId],
      mimeType: "application/json",
      appProperties: { app: APP_MARKER, role: "copy-map" },
    },
    bytes,
  );
  return created.id;
}

async function findExisting(api: Api, folderId: string, sourceId: string): Promise<Copied | null> {
  const safe = sourceId.replace(/'/g, "");
  if (!safe || !folderId) return null;
  const listed = await driveListAll(
    fetchOf(api),
    api.token,
    `'${folderId}' in parents and trashed = false and appProperties has { key='sourceId' and value='${safe}' }`,
  );
  const hit = listed.find((file) => file.appProperties?.sourceId === sourceId);
  if (!hit?.id) return null;
  return { id: hit.id, url: fileUrl(hit.id, hit.name || ""), name: hit.name || "" };
}

async function uploadCopy(api: Api, folderId: string, bytes: Blob, name: string, sourceId: string, mime: string): Promise<Copied> {
  const typed = bytes.type === mime ? bytes : new Blob([bytes], { type: mime });
  const created = await driveUpload(
    fetchOf(api),
    api.token,
    {
      name,
      parents: [folderId],
      mimeType: mime,
      appProperties: { app: APP_MARKER, role: "file", sourceId },
    },
    typed,
  );
  return { id: created.id, url: fileUrl(created.id, name), name };
}

async function tryCopy(api: Api, job: Job, folderId: string): Promise<Copied | null> {
  const props = { app: APP_MARKER, role: "file", sourceId: job.key };
  const mime = /\.pdf$/i.test(job.name) ? "application/pdf" : "image/jpeg";
  if (!job.sourceId || job.sourceId.startsWith("http")) return null;
  try {
    const copied = await driveCopy(fetchOf(api), api.token, job.sourceId, {
      name: job.name,
      parents: [folderId],
      appProperties: props,
    });
    return { id: copied.id, url: fileUrl(copied.id, job.name), name: job.name };
  } catch {
    try {
      const blob = await driveDownload(fetchOf(api), api.token, job.sourceId);
      return uploadCopy(api, folderId, blob, job.name, job.key, blob.type || mime);
    } catch {
      return null;
    }
  }
}

export type HandoverResume = {
  sourceId: string;
  email: string;
  connection: Connection;
  progress: string;
};

type ResumeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function handoverResumeKey(sourceId: string, email: string) {
  return `safety.handover.resume:${encodeURIComponent(sourceId)}:${encodeURIComponent(email.trim().toLowerCase())}`;
}

export function readHandoverResume(storage: ResumeStorage, sourceId: string, email: string): HandoverResume | null {
  try {
    const raw = storage.getItem(handoverResumeKey(sourceId, email));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HandoverResume>;
    const who = email.trim().toLowerCase();
    if (parsed.sourceId !== sourceId || (parsed.email || "").toLowerCase() !== who) return null;
    if (!parsed.connection?.spreadsheetId) return null;
    return {
      sourceId,
      email: who,
      connection: {
        spreadsheetId: parsed.connection.spreadsheetId,
        rootFolderId: parsed.connection.rootFolderId || "",
        photoFolderId: parsed.connection.photoFolderId || "",
      },
      progress: parsed.progress || "",
    };
  } catch {
    return null;
  }
}

export function writeHandoverResume(storage: ResumeStorage, resume: HandoverResume) {
  const email = resume.email.trim().toLowerCase();
  try {
    storage.setItem(
      handoverResumeKey(resume.sourceId, email),
      JSON.stringify({ ...resume, email, sourceId: resume.sourceId }),
    );
  } catch {
    /* 브라우저가 저장을 막아도 복사는 계속합니다. */
  }
}

function checklistJobs(rows: Checklist[], skipIds: Set<string>): Job[] {
  const jobs: Job[] = [];
  rows.forEach((row) => {
    row.answers.forEach((answer) => {
      answer.photos.forEach((photo, index) => {
        if (!photo.id && !photo.url) return;
        if (!photo.id && !driveIdFromUrl(photo.url)) return;
        if (photo.id && skipIds.has(photo.id)) return;
        const sourceId = photo.id || driveIdFromUrl(photo.url);
        const key = sourceId || photo.url;
        jobs.push({
          key,
          sourceId,
          url: photo.url,
          name: `${answer.itemId || "항목"}-${index + 1}.jpg`,
          dest: "photos",
        });
      });
    });
  });
  return jobs;
}

function photoJobs(records: Fault[], skipIds: Set<string>): Job[] {
  const jobs: Job[] = [];
  records.forEach((record) => {
    const slots = [
      { id: record.beforeId, url: record.beforeUrl, suffix: "전" },
      { id: record.afterId, url: record.afterUrl, suffix: "후" },
    ];
    slots.forEach((slot) => {
      if (!slot.id && !slot.url) return;
      if (slot.id && skipIds.has(slot.id)) return;
      const sourceId = slot.id || driveIdFromUrl(slot.url);
      const key = sourceId || slot.url;
      const place = record.location.replace(/[\\/:*?"<>|]/g, "").slice(0, 40) || "점검";
      jobs.push({
        key,
        sourceId,
        url: slot.url,
        name: `${place}-${slot.suffix}.jpg`,
        dest: "photos",
      });
    });
  });
  return jobs;
}

function dedupe(jobs: Job[]) {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    if (!job.key || seen.has(job.key)) return false;
    seen.add(job.key);
    return true;
  });
}

async function folderJobs(api: Api, sourceRootId: string, legal: LegalItem[]) {
  const jobs: Job[] = [];
  const failures: CopyFailure[] = [];
  if (!sourceRootId) return { jobs, failures };
  let children: { id?: string; name?: string; mimeType?: string }[] = [];
  try {
    children = await driveListAll(fetchOf(api), api.token, `'${sourceRootId}' in parents and trashed = false`);
  } catch {
    legal.forEach((item) => {
      if (!item.evidence.startsWith("http")) return;
      failures.push({
        sourceId: driveIdFromUrl(item.evidence),
        name: `${item.name} 증빙`,
        url: item.evidence,
        reason: "증빙 폴더를 읽지 못했습니다. 예전 링크는 그대로 둡니다.",
      });
    });
    return { jobs, failures };
  }
  const evidenceRoot = children.find((file) => file.name === EVIDENCE_FOLDER_NAME && file.mimeType === FOLDER);
  if (evidenceRoot?.id) {
    const items = await driveListAll(fetchOf(api), api.token, `'${evidenceRoot.id}' in parents and trashed = false`).catch(() => []);
    for (const item of items) {
      if (item.mimeType !== FOLDER || !item.id || !item.name) continue;
      let files: { id?: string; name?: string; mimeType?: string }[] = [];
      try {
        files = await driveListAll(fetchOf(api), api.token, `'${item.id}' in parents and trashed = false`);
      } catch {
        failures.push({
          sourceId: item.id,
          name: `${item.name} 증빙`,
          url: `https://drive.google.com/drive/folders/${item.id}`,
          reason: "증빙 파일을 읽지 못했습니다. 예전 링크는 그대로 둡니다.",
        });
        continue;
      }
      files.forEach((file) => {
        if (!file.id || file.mimeType === FOLDER) return;
        jobs.push({
          key: file.id,
          sourceId: file.id,
          url: `https://drive.google.com/file/d/${file.id}/view`,
          name: file.name || `${item.name}.pdf`,
          dest: "evidence",
          evidenceItem: item.name,
        });
      });
    }
  }
  const reportRoot = children.find((file) => file.name === REPORT_FOLDER_NAME && file.mimeType === FOLDER)
    || children.find((file) => file.name === REPORT_FOLDER_LEGACY && file.mimeType === FOLDER);
  if (reportRoot?.id) {
    const files = await driveListAll(fetchOf(api), api.token, `'${reportRoot.id}' in parents and trashed = false`).catch(() => []);
    files.forEach((file) => {
      if (!file.id || file.mimeType === FOLDER) return;
      jobs.push({
        key: file.id,
        sourceId: file.id,
        url: `https://drive.google.com/file/d/${file.id}/view`,
        name: file.name || "보고서.pdf",
        dest: "report",
      });
    });
  }
  return { jobs, failures };
}

async function jobsFromEvidenceLinks(api: Api, legal: LegalItem[], destRootId: string) {
  const jobs: Job[] = [];
  const failures: CopyFailure[] = [];
  for (const item of legal) {
    if (!item.evidence.startsWith("http")) continue;
    const folderId = driveIdFromUrl(item.evidence);
    if (!folderId) continue;
    const folder = await driveGet(fetchOf(api), api.token, folderId).catch(() => null);
    const parentId = folder?.parents?.[0] || "";
    const parent = parentId ? await driveGet(fetchOf(api), api.token, parentId).catch(() => null) : null;
    if (parentId === destRootId || parent?.parents?.includes(destRootId)) continue;
    let files: { id?: string; name?: string; mimeType?: string }[] = [];
    try {
      files = await driveListAll(fetchOf(api), api.token, `'${folderId}' in parents and trashed = false`);
    } catch {
      failures.push({
        sourceId: folderId,
        name: `${item.name} 증빙`,
        url: item.evidence,
        reason: "증빙 폴더를 읽지 못했습니다. 예전 링크는 그대로 둡니다.",
      });
      continue;
    }
    files.forEach((file) => {
      if (!file.id || file.mimeType === FOLDER) return;
      jobs.push({
        key: file.id,
        sourceId: file.id,
        url: `https://drive.google.com/file/d/${file.id}/view`,
        name: file.name || `${item.name}.pdf`,
        dest: "evidence",
        evidenceItem: item.name,
      });
    });
  }
  return { jobs, failures };
}

export async function copySchoolFiles(
  api: Api,
  source: { spreadsheetId: string; rootFolderId: string; snapshot: SchoolSnapshot },
  dest: Connection,
  options?: CopyOptions,
) {
  const loaded = await loadMap(api, dest.rootFolderId, source.spreadsheetId, source.rootFolderId);
  const map = loaded.map;
  if (source.spreadsheetId) map.sourceSpreadsheetId = source.spreadsheetId;
  if (source.rootFolderId) map.sourceRootId = source.rootFolderId;
  let mapFileId = loaded.fileId;
  mapFileId = await saveMap(api, dest.rootFolderId, map, mapFileId).catch(() => mapFileId);
  const destIds = new Set(Object.values(map.copied).map((item) => item.id));
  const photoFolderId = dest.photoFolderId || (await ensureFolder(api, dest.rootFolderId, PHOTO_FOLDER_NAME));
  const folders = await folderJobs(api, map.sourceRootId, source.snapshot.legal);
  const linkedEvidence = folders.jobs.some((job) => job.dest === "evidence")
    ? { jobs: [], failures: [] }
    : await jobsFromEvidenceLinks(api, source.snapshot.legal, dest.rootFolderId);
  const jobs = dedupe([
    ...photoJobs(source.snapshot.records, destIds),
    ...checklistJobs(source.snapshot.checklists || [], destIds),
    ...folders.jobs,
    ...linkedEvidence.jobs,
  ]);
  const earlyFailures = [...folders.failures, ...linkedEvidence.failures];
  const total = jobs.length + earlyFailures.length;
  let seen = 0;
  const report = () => options?.onProgress?.(copyProgressText(seen, total));
  report();
  const folderByItem = new Map<string, string>();
  const failed = new Map<string, CopyFailure>();
  earlyFailures.forEach((failure) => failed.set(failure.sourceId || failure.name, failure));
  seen += earlyFailures.length;

  async function folderFor(job: Job) {
    if (job.dest === "photos") return photoFolderId;
    if (job.dest === "report") {
      const listed = await driveListAll(fetchOf(api), api.token, `'${dest.rootFolderId}' in parents and trashed = false and mimeType = '${FOLDER}'`).catch(() => []);
      const kept = listed.find((file) => file.name === REPORT_FOLDER_NAME) || listed.find((file) => file.name === REPORT_FOLDER_LEGACY);
      if (kept?.id) return kept.id;
      return ensureFolder(api, dest.rootFolderId, REPORT_FOLDER_NAME);
    }
    const parent = await ensureFolder(api, dest.rootFolderId, EVIDENCE_FOLDER_NAME);
    const item = await ensureFolder(api, parent, job.evidenceItem || "항목");
    if (job.evidenceItem) folderByItem.set(job.evidenceItem, item);
    return item;
  }

  async function keepVisible(job: Job, made: Copied) {
    if (job.dest !== "photos") return;
    await ensureCopiedPhotoPreview(api, dest.spreadsheetId, made.id).catch(() => undefined);
  }

  async function one(job: Job) {
    const known = map.copied[job.key];
    if (known?.id) {
      const still = await driveGet(fetchOf(api), api.token, known.id).catch(() => null);
      if (still?.id) {
        if (job.evidenceItem) await folderFor(job);
        await keepVisible(job, known);
        return known;
      }
      delete map.copied[job.key];
    }
    const folderId = await folderFor(job);
    const existing = await findExisting(api, folderId, job.key);
    if (existing) {
      map.copied[job.key] = existing;
      mapFileId = await saveMap(api, dest.rootFolderId, map, mapFileId).catch(() => mapFileId);
      await keepVisible(job, existing);
      return existing;
    }
    const made = await tryCopy(api, job, folderId);
    if (!made) return null;
    await sharePhotoReaders(api, made.id, options?.readers || []);
    map.copied[job.key] = made;
    mapFileId = await saveMap(api, dest.rootFolderId, map, mapFileId).catch(() => mapFileId);
    if (job.evidenceItem) folderByItem.set(job.evidenceItem, folderId);
    await keepVisible(job, made);
    return made;
  }

  const pending: Job[] = [];
  for (const job of jobs) {
    seen += 1;
    report();
    const made = await one(job);
    if (!made) {
      pending.push(job);
      failed.set(job.key, {
        sourceId: job.sourceId,
        name: job.name,
        url: job.url,
        reason: "파일을 읽지 못했습니다. 예전 링크는 그대로 둡니다.",
      });
    } else failed.delete(job.key);
  }
  if (pending.length && options?.requestFolderAccess) {
    const granted = await options.requestFolderAccess().catch(() => []);
    const listed: { id?: string; name?: string }[] = [];
    for (const folderId of granted) {
      const children = await driveListAll(fetchOf(api), api.token, `'${folderId}' in parents and trashed = false`).catch(() => []);
      for (const child of children) {
        if (!child.id || child.mimeType === FOLDER) {
          if (child.id && child.mimeType === FOLDER) {
            const nested = await driveListAll(fetchOf(api), api.token, `'${child.id}' in parents and trashed = false`).catch(() => []);
            listed.push(...nested.filter((file) => file.mimeType !== FOLDER));
          }
          continue;
        }
        listed.push(child);
      }
    }
    const taken = new Set<string>();
    for (const job of pending) {
      const sourceId = grantedRetryId(job, listed, taken);
      if (sourceId) taken.add(sourceId);
      const made = sourceId ? await tryCopy(api, { ...job, sourceId }, await folderFor(job)) : await one(job);
      if (!made) continue;
      if (sourceId) await sharePhotoReaders(api, made.id, options?.readers || []);
      await keepVisible(job, made);
      map.copied[job.key] = made;
      mapFileId = await saveMap(api, dest.rootFolderId, map, mapFileId).catch(() => mapFileId);
      failed.delete(job.key);
    }
  }
  const copiedKeys = new Set(Object.keys(map.copied));
  const linked = jobs.filter((job) => !copiedKeys.has(job.key)).length + earlyFailures.length;
  const applied = applyCopiedFiles(source.snapshot.records, source.snapshot.legal, map, folderByItem);
  const checklists = applyCopiedChecklists(source.snapshot.checklists || [], map);
  const evidenceCopied = new Set(
    jobs.filter((job) => job.dest === "evidence" && job.evidenceItem && copiedKeys.has(job.key)).map((job) => job.evidenceItem),
  );
  applied.legal = applied.legal.map((item) => (evidenceCopied.has(item.name) ? item : source.snapshot.legal.find((row) => row.name === item.name) || item));
  await relocatePhotoPreviews(
    api,
    source.spreadsheetId || dest.spreadsheetId,
    dest.spreadsheetId,
    map.copied,
  ).catch(() => undefined);
  return {
    records: applied.records,
    legal: applied.legal,
    checklists,
    photosCopied: jobs.filter((job) => copiedKeys.has(job.key)).length,
    photosLinked: linked,
    failed: [...failed.values()],
    photoFolderId,
  };
}
