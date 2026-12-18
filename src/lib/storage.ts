import type { ActiveSession, LocalState, Settings } from "@/lib/types";
import type { SyncEvent } from "@/shared/api";

const PREFIX = "studydeck:state:v1";
export const GUEST_SCOPE = "guest";

export const DEFAULT_SETTINGS: Settings = {
  dailyGoal: 20,
  defaultMockCount: 50,
  defaultMockMinutes: 30,
  showSourceInPractice: true,
  autoNextOnCorrect: true,
  studyMode: false,
  telemetryEnabled: true,
  activeBankId: "",
};

export function defaultState(): LocalState {
  return {
    schemaVersion: 1,
    events: [],
    ackedEventIds: [],
    telemetryAckedEventIds: [],
    activeSession: null,
    activeSessionsByBank: {},
    examHistory: {},
    guestImportedForUsers: [],
    settings: { ...DEFAULT_SETTINGS },
    displayName: "",
    syncCursor: 0,
    lastSyncedAt: null,
  };
}

function keyFor(scope: string): string {
  return `${PREFIX}:${scope}`;
}

const EVENT_TYPES: Record<string, true> = {
  "attempt.record": true,
  "favorite.set": true,
  "exam.completed": true,
  "card.reviewed": true,
  "card.state": true,
};

function isOptionIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && item.length > 0);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function hasValidPayload(event: Record<string, unknown>): boolean {
  const payload = event.payload as Record<string, unknown> | null;
  if (!payload) return false;
  switch (event.type) {
    case "attempt.record":
      return (
        typeof payload.bankId === "string" &&
        typeof payload.questionId === "string" &&
        isOptionIdArray(payload.selected) &&
        (payload.mode === "practice" || payload.mode === "mock")
      );
    case "favorite.set":
      return (
        typeof payload.bankId === "string" &&
        typeof payload.questionId === "string" &&
        typeof payload.favorite === "boolean"
      );
    case "exam.completed":
      return (
        typeof payload.bankId === "string" &&
        typeof payload.totalQuestions === "number" &&
        payload.totalQuestions > 0 &&
        Array.isArray(payload.answers) &&
        payload.answers.every(
          (answer) =>
            Boolean(answer) &&
            typeof answer === "object" &&
            typeof (answer as Record<string, unknown>).questionId === "string" &&
            isOptionIdArray((answer as Record<string, unknown>).selected),
        ) &&
        isIsoDate(payload.startedAt) &&
        isIsoDate(payload.completedAt) &&
        typeof payload.durationMs === "number"
      );
    case "card.reviewed":
      return (
        typeof payload.cardId === "string" &&
        (payload.rating === "again" ||
          payload.rating === "hard" ||
          payload.rating === "good" ||
          payload.rating === "easy")
      );
    case "card.state": {
      if (typeof payload.cardId !== "string") return false;
      if (payload.state === null) return true;
      if (!payload.state || typeof payload.state !== "object") return false;
      const state = payload.state as Record<string, unknown>;
      return (
        typeof state.intervalDays === "number" &&
        typeof state.ease === "number" &&
        isIsoDate(state.dueAt) &&
        typeof state.reps === "number" &&
        typeof state.lapses === "number"
      );
    }
    default:
      return false;
  }
}

function isSyncEvent(value: unknown): value is SyncEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.id === "string" &&
    event.id.length > 0 &&
    isIsoDate(event.at) &&
    typeof event.type === "string" &&
    EVENT_TYPES[event.type] === true &&
    Boolean(event.payload) &&
    typeof event.payload === "object" &&
    hasValidPayload(event)
  );
}

export function dedupeEvents(events: readonly SyncEvent[]): SyncEvent[] {
  const seen = new Set<string>();
  const result: SyncEvent[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    result.push(event);
  }
  return result;
}

export function mergeEvents(base: readonly SyncEvent[], incoming: readonly SyncEvent[]): SyncEvent[] {
  const merged = dedupeEvents([...base, ...incoming]);
  merged.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return merged;
}

export const MAX_EXAM_HISTORY = 20;

export function pruneExamHistory(
  history: Record<string, ActiveSession>,
  limit = MAX_EXAM_HISTORY,
): Record<string, ActiveSession> {
  const entries = Object.entries(history);
  if (entries.length <= limit) return history;
  entries.sort(([, a], [, b]) => {
    const timeA = Date.parse(a.submittedAt ?? a.createdAt ?? a.startedAt ?? "") || 0;
    const timeB = Date.parse(b.submittedAt ?? b.createdAt ?? b.startedAt ?? "") || 0;
    return timeB - timeA || b.id.localeCompare(a.id);
  });
  return Object.fromEntries(entries.slice(0, limit));
}

function migrateActiveSession(raw: unknown): ActiveSession | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const session = raw as ActiveSession;
  if (typeof session.id !== "string" || !session.id || typeof session.bankId !== "string" || !session.bankId) {
    return null;
  }
  if (
    session.kind === "practice" &&
    session.status === "active" &&
    Array.isArray(session.questionIds) &&
    session.questionIds.length > 0 &&
    session.questionIds.every((id) => Boolean(session.revealed?.[id]))
  ) {
    // Older builds left fully answered practice sessions "active" and showed
    // them as resumable. Preserve every event/answer, migrate only the status.
    return { ...session, status: "completed" };
  }
  return session;
}

export function normalizeState(raw: unknown): LocalState {
  if (!raw || typeof raw !== "object") return defaultState();
  const value = raw as Partial<LocalState>;
  if (value.schemaVersion !== 1) throw new Error("备份/本地数据的 schemaVersion 不是 1");
  const rawEvents = Array.isArray(value.events) ? value.events : [];
  const invalid = rawEvents.find((event) => !isSyncEvent(event));
  if (invalid) throw new Error("本地数据包含无法识别的事件，已停止写入以保留原始数据");
  const events = rawEvents as SyncEvent[];
  const settings = { ...DEFAULT_SETTINGS, ...(value.settings ?? {}) };
  const activeBankId = typeof settings.activeBankId === "string" ? settings.activeBankId : "";
  const activeSessionsByBank: Record<string, ActiveSession> = {};
  if (
    value.activeSessionsByBank &&
    typeof value.activeSessionsByBank === "object" &&
    !Array.isArray(value.activeSessionsByBank)
  ) {
    for (const [bankId, rawSession] of Object.entries(value.activeSessionsByBank)) {
      const migrated = migrateActiveSession(rawSession);
      if (migrated) {
        const key = migrated.bankId || bankId;
        if (key) activeSessionsByBank[key] = migrated;
      }
    }
  }
  const legacySession = migrateActiveSession(value.activeSession);
  if (legacySession && legacySession.bankId && !activeSessionsByBank[legacySession.bankId]) {
    activeSessionsByBank[legacySession.bankId] = legacySession;
  }
  const activeSession = activeBankId ? (activeSessionsByBank[activeBankId] ?? null) : (legacySession ?? null);
  const rawExamHistory: Record<string, ActiveSession> = {};
  if (value.examHistory && typeof value.examHistory === "object" && !Array.isArray(value.examHistory)) {
    for (const [sessionId, rawSnapshot] of Object.entries(value.examHistory)) {
      const migrated = migrateActiveSession(rawSnapshot);
      if (migrated) {
        const key = migrated.id || sessionId;
        if (key) rawExamHistory[key] = migrated;
      }
    }
  }
  const examHistory = pruneExamHistory(rawExamHistory, MAX_EXAM_HISTORY);
  const guestImportedForUsers = Array.isArray(value.guestImportedForUsers)
    ? [...new Set(value.guestImportedForUsers.filter((id): id is string => typeof id === "string" && id.length > 0))]
    : [];
  return {
    schemaVersion: 1,
    events: mergeEvents([], events),
    ackedEventIds: Array.isArray(value.ackedEventIds)
      ? value.ackedEventIds.filter((id): id is string => typeof id === "string")
      : [],
    telemetryAckedEventIds: Array.isArray(value.telemetryAckedEventIds)
      ? value.telemetryAckedEventIds.filter((id): id is string => typeof id === "string")
      : [],
    activeSession,
    activeSessionsByBank,
    examHistory,
    guestImportedForUsers,
    settings: {
      dailyGoal: clampNumber(settings.dailyGoal, 1, 300, DEFAULT_SETTINGS.dailyGoal),
      defaultMockCount: clampNumber(settings.defaultMockCount, 1, 10_000, DEFAULT_SETTINGS.defaultMockCount),
      defaultMockMinutes: clampNumber(settings.defaultMockMinutes, 1, 300, DEFAULT_SETTINGS.defaultMockMinutes),
      showSourceInPractice: Boolean(settings.showSourceInPractice),
      autoNextOnCorrect:
        typeof settings.autoNextOnCorrect === "boolean" ? settings.autoNextOnCorrect : DEFAULT_SETTINGS.autoNextOnCorrect,
      studyMode: typeof settings.studyMode === "boolean" ? settings.studyMode : DEFAULT_SETTINGS.studyMode,
      telemetryEnabled:
        typeof settings.telemetryEnabled === "boolean" ? settings.telemetryEnabled : DEFAULT_SETTINGS.telemetryEnabled,
      activeBankId,
    },
    displayName: typeof value.displayName === "string" ? value.displayName.slice(0, 32) : "",
    syncCursor: typeof value.syncCursor === "number" && value.syncCursor >= 0 ? Math.floor(value.syncCursor) : 0,
    lastSyncedAt: typeof value.lastSyncedAt === "string" ? value.lastSyncedAt : null,
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

let lastStorageError: string | null = null;
const blockedScopes = new Set<string>();
const corruptedRawByScope = new Map<string, string>();

export function takeStorageError(): string | null {
  const error = lastStorageError;
  lastStorageError = null;
  return error;
}

export function getRawCorruptedState(scope: string): string | null {
  if (!blockedScopes.has(scope)) return null;
  const cached = corruptedRawByScope.get(scope);
  if (cached !== undefined) return cached;
  try {
    return localStorage.getItem(keyFor(scope));
  } catch {
    return null;
  }
}

export function loadState(scope: string): LocalState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(scope));
    if (!raw) return defaultState();
    const normalized = normalizeState(JSON.parse(raw));
    blockedScopes.delete(scope);
    corruptedRawByScope.delete(scope);
    return normalized;
  } catch (error) {
    lastStorageError =
      error instanceof Error
        ? `本地数据读取失败：${error.message}。原始数据未被覆盖；当前进度仅保存在内存中，请先导出或清除。`
        : "本地数据读取失败；原始数据未被覆盖。";
    blockedScopes.add(scope);
    if (raw !== null) corruptedRawByScope.set(scope, raw);
    return defaultState();
  }
}

export function saveState(scope: string, state: LocalState): { ok: boolean; error?: string } {
  if (blockedScopes.has(scope)) {
    return { ok: false, error: lastStorageError ?? "本地数据处于保护状态，未写入新数据。" };
  }
  try {
    localStorage.setItem(keyFor(scope), JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "浏览器存储不可用";
    lastStorageError = `本地保存失败：${detail}。当前进度保留在内存中，请导出备份或释放浏览器存储空间。`;
    return { ok: false, error: lastStorageError };
  }
}

export function clearState(scope: string): void {
  try {
    localStorage.removeItem(keyFor(scope));
    blockedScopes.delete(scope);
    corruptedRawByScope.delete(scope);
    lastStorageError = null;
  } catch {
    lastStorageError = "无法清除本地数据，请检查浏览器存储权限。";
  }
}

export interface BackupFile {
  app: "study-deck";
  version: 1;
  exportedAt: string;
  scope: string;
  state: LocalState;
}

export function exportBackup(scope: string, state: LocalState): BackupFile {
  return {
    app: "study-deck",
    version: 1,
    exportedAt: new Date().toISOString(),
    scope,
    // Backups carry learning data only. Auth is a cookie, and sync cursors /
    // ack state are per-device metadata that must never be restored across users.
    state: {
      ...state,
      ackedEventIds: [],
      telemetryAckedEventIds: [],
      syncCursor: 0,
      lastSyncedAt: null,
    },
  };
}

export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("不是有效的 JSON 文件");
  }
  if (!raw || typeof raw !== "object") throw new Error("备份内容为空或格式错误");
  const backup = raw as Partial<BackupFile>;
  if (backup.app !== "study-deck" || backup.version !== 1) {
    throw new Error("不是砺知 StudyDeck v1 备份文件");
  }
  if (!backup.state) throw new Error("备份缺少 state");
  const state = normalizeState(backup.state);
  const hasSessions = Boolean(state.activeSession) || Object.keys(state.activeSessionsByBank ?? {}).length > 0;
  if (state.events.length === 0 && !hasSessions) {
    throw new Error("备份中没有可恢复的学习数据");
  }
  return {
    app: "study-deck",
    version: 1,
    exportedAt: typeof backup.exportedAt === "string" ? backup.exportedAt : new Date().toISOString(),
    scope: typeof backup.scope === "string" ? backup.scope : GUEST_SCOPE,
    state,
  };
}

export function makeEventId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}
