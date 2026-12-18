import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getQuestion, getBank } from "@/lib/bank";
import { computeGlobalStats, projectEvents } from "@/lib/projection";
import { createSession, srsNext, summarizeSession, type SessionSummary } from "@/lib/session";
import {
  GUEST_SCOPE,
  defaultState,
  exportBackup,
  loadState,
  makeEventId,
  mergeEvents,
  parseBackup,
  pruneExamHistory,
  saveState,
  clearState,
  takeStorageError,
  type BackupFile,
} from "@/lib/storage";
import { pendingEvents, runSync, SyncAbortedError } from "@/lib/sync";
import * as cloud from "@/lib/cloud";
import { toast } from "@/components/base/toast/toast";
import type {
  ActiveSession,
  AppProjection,
  AuthState,
  Bank,
  CardProjection,
  GlobalStats,
  LocalState,
  SessionConfig,
  Settings,
  SyncResult,
  SyncState,
} from "@/lib/types";
import { LIMITS } from "@/shared/api";
import type {
  AttemptEvent,
  CardRating,
  CardReviewedEvent,
  CardStateEvent,
  ExamCompletedPayload,
  ExamEvent,
  FavoriteEvent,
  PublicUser,
} from "@/shared/api";

interface AdoptionPrompt {
  user: PublicUser;
  guestEventCount: number;
}

interface StoreActions {
  startSession: (config: SessionConfig) => ActiveSession | null;
  abandonSession: () => void;
  setSessionAnswer: (questionId: string, selected: string[]) => void;
  answerPractice: (questionId: string, selected: string[]) => void;
  finishPractice: () => void;
  moveQuestion: (index: number) => void;
  toggleFlag: (questionId: string) => void;
  toggleSessionStudyMode: () => void;
  submitMock: () => SessionSummary | null;
  toggleFavorite: (questionId: string) => void;
  rateCard: (cardId: string, rating: CardRating) => void;
  resetCardState: (cardId: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  selectBank: (bankId: string) => void;
  setDisplayName: (name: string) => void;
  restoreBackup: (text: string, mode: "merge" | "replace") => { events: number; questions: number };
  clearLocalData: () => void;
  exportBackupFile: () => BackupFile;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  syncNow: () => Promise<SyncResult>;
  resolveAdoption: (accept: boolean) => Promise<void>;
  dismissAuthError: () => void;
}

interface StoreValue {
  state: LocalState;
  scope: string;
  activeBank: Bank;
  projection: AppProjection;
  globalStats: GlobalStats;
  session: ActiveSession | null;
  activeSession: ActiveSession | null;
  auth: AuthState;
  sync: SyncState;
  isOnline: boolean;
  adoption: AdoptionPrompt | null;
  storageError: string | null;
  actions: StoreActions;
}

const StoreContext = createContext<StoreValue | null>(null);

function userScope(user: PublicUser): string {
  return `user:${user.id}`;
}

function readNavigatorOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getSessionsMap(state: LocalState): Record<string, ActiveSession> {
  if (state.activeSessionsByBank) return state.activeSessionsByBank;
  return state.activeSession?.bankId ? { [state.activeSession.bankId]: state.activeSession } : {};
}

function getBankSession(state: LocalState, bankId: string): ActiveSession | null {
  return getSessionsMap(state)[bankId] ?? null;
}

function withBankSession(state: LocalState, bankId: string, nextSession: ActiveSession | null): LocalState {
  const nextMap = { ...getSessionsMap(state) };
  if (nextSession) {
    nextMap[bankId] = nextSession;
  } else {
    delete nextMap[bankId];
  }
  const activeBankId = getBank(state.settings.activeBankId).bankId;
  return {
    ...state,
    activeSessionsByBank: nextMap,
    activeSession: nextMap[activeBankId] ?? null,
  };
}

function attemptEvent(
  questionId: string,
  bankId: string,
  selected: string[],
  mode: "practice" | "mock",
  at: string,
): AttemptEvent {
  return {
    id: makeEventId(),
    type: "attempt.record",
    at,
    payload: { bankId, questionId, selected: [...selected], mode },
  };
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [scope, setScope] = useState(GUEST_SCOPE);
  const [state, setState] = useState<LocalState>(() => loadState(GUEST_SCOPE));
  const [auth, setAuth] = useState<AuthState>({ user: null, loading: true, error: null });
  const [sync, setSync] = useState<SyncState>({
    status: "offline",
    lastError: null,
    pending: 0,
    lastPulledAt: null,
  });
  const [isOnline, setIsOnline] = useState<boolean>(readNavigatorOnline);
  const [adoption, setAdoption] = useState<AdoptionPrompt | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  const stateRef = useRef(state);
  const scopeRef = useRef(scope);
  const authRef = useRef(auth);
  const isOnlineRef = useRef(isOnline);
  const adoptionRef = useRef<AdoptionPrompt | null>(null);
  const generationRef = useRef(0);
  const syncAbortRef = useRef<AbortController | null>(null);
  const syncRunRef = useRef<Promise<SyncResult> | null>(null);
  stateRef.current = state;
  scopeRef.current = scope;
  authRef.current = auth;
  isOnlineRef.current = isOnline;
  adoptionRef.current = adoption;

  const invalidateSync = useCallback(() => {
    generationRef.current += 1;
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
  }, []);

  const commit = useCallback((next: LocalState, nextScope = scopeRef.current) => {
    stateRef.current = next;
    setState(next);
    const saved = saveState(nextScope, next);
    setStorageError(saved.ok ? null : (saved.error ?? "本地保存失败"));
    setSync((current) => ({
      ...current,
      pending: pendingEvents(next.events, next.ackedEventIds).length,
    }));
  }, []);

  const update = useCallback(
    (producer: (current: LocalState) => LocalState) => {
      commit(producer(stateRef.current));
    },
    [commit],
  );

  const switchScope = useCallback(
    (nextScope: string) => {
      invalidateSync();
      setAdoption(null);
      const next = loadState(nextScope);
      setStorageError(takeStorageError());
      scopeRef.current = nextScope;
      stateRef.current = next;
      setScope(nextScope);
      setState(next);
      setSync((current) => ({
        ...current,
        pending: pendingEvents(next.events, next.ackedEventIds).length,
      }));
    },
    [invalidateSync],
  );

  const activeBank = useMemo(() => getBank(state.settings.activeBankId), [state.settings.activeBankId]);
  const projection = useMemo(
    () => projectEvents(state.events, activeBank.bankId, state.examHistory),
    [activeBank.bankId, state.events, state.examHistory],
  );
  const globalStats = useMemo(() => computeGlobalStats(state.events), [state.events]);
  const session = useMemo(() => getBankSession(state, activeBank.bankId), [state, activeBank.bankId]);
  const exposedState = useMemo<LocalState>(
    () => (state.activeSession === session ? state : { ...state, activeSession: session }),
    [state, session],
  );

  const performSync = useCallback(async (): Promise<SyncResult> => {
    if (syncRunRef.current) return syncRunRef.current;
    const currentPending = () => pendingEvents(stateRef.current.events, stateRef.current.ackedEventIds).length;
    if (authRef.current.loading) {
      return { ok: false, error: "正在确认登录状态，请稍后再试。", pending: currentPending(), status: "offline" };
    }
    const user = authRef.current.user;
    if (!user) {
      return { ok: false, error: "请先登录云端账号后再同步。", pending: currentPending(), status: "offline" };
    }
    if (adoptionRef.current) {
      return { ok: false, error: "请先选择是否导入本机匿名练习记录。", pending: currentPending(), status: "offline" };
    }
    const expectedScope = userScope(user);
    if (scopeRef.current !== expectedScope) {
      return { ok: false, error: "账号范围正在切换，请稍后再试。", pending: currentPending(), status: "offline" };
    }
    if (!isOnlineRef.current) {
      const error = "当前处于离线状态，联网后请重试。";
      setSync((current) => ({ ...current, status: "offline", lastError: error }));
      return { ok: false, error, pending: currentPending(), status: "offline" };
    }

    const generation = generationRef.current;
    const controller = new AbortController();
    syncAbortRef.current = controller;
    const snapshot = stateRef.current;
    const queued = pendingEvents(snapshot.events, snapshot.ackedEventIds);

    const run = (async (): Promise<SyncResult> => {
      setSync((current) => ({ ...current, status: "syncing", lastError: null }));
      try {
        const result = await runSync({
          api: {
            push: (events, signal) => cloud.pushEvents(events, signal),
            pull: (cursor, signal) => cloud.pullEvents(cursor, 500, signal),
          },
          events: queued,
          cursor: snapshot.syncCursor,
          signal: controller.signal,
          isCurrent: () =>
            generationRef.current === generation &&
            scopeRef.current === expectedScope &&
            !controller.signal.aborted,
        });
        if (generationRef.current !== generation || scopeRef.current !== expectedScope) {
          return { ok: false, error: "同步已取消。", pending: currentPending(), status: "offline" };
        }

        const current = stateRef.current;
        const merged = mergeEvents(current.events, result.pulled);
        const acked = new Set(current.ackedEventIds);
        for (const id of result.pushedIds) acked.add(id);
        for (const event of result.pulled) acked.add(event.id);
        const liveIds = new Set(merged.map((event) => event.id));
        const next: LocalState = {
          ...current,
          events: merged,
          ackedEventIds: [...acked].filter((id) => liveIds.has(id)),
          syncCursor: result.cursor,
          lastSyncedAt: new Date().toISOString(),
        };
        commit(next);
        const remaining = pendingEvents(next.events, next.ackedEventIds).length;
        setSync({
          status: "idle",
          lastError: null,
          pending: remaining,
          lastPulledAt: new Date().toISOString(),
        });
        return { ok: true, pending: remaining, status: "idle" };
      } catch (error) {
        if (error instanceof SyncAbortedError || controller.signal.aborted) {
          if (!isOnlineRef.current) {
            const offlineMsg = "网络连接已断开，同步已暂停。";
            setSync((current) => ({ ...current, status: "offline", lastError: offlineMsg }));
            return { ok: false, error: offlineMsg, pending: currentPending(), status: "offline" };
          }
          return { ok: false, error: "同步已取消。", pending: currentPending(), status: isOnlineRef.current ? "idle" : "offline" };
        }
        if (generationRef.current !== generation || scopeRef.current !== expectedScope) {
          return { ok: false, error: "同步已取消。", pending: currentPending(), status: "offline" };
        }
        const offline = !isOnlineRef.current || !readNavigatorOnline();
        if (offline) {
          isOnlineRef.current = false;
          setIsOnline(false);
        }
        const message = offline
          ? "当前处于离线状态，联网后请重试。"
          : error instanceof Error
            ? error.message
            : "同步失败";
        const nextStatus: SyncState["status"] = offline ? "offline" : "error";
        setSync((current) => ({
          ...current,
          status: nextStatus,
          lastError: message,
        }));
        return { ok: false, error: message, pending: currentPending(), status: nextStatus };
      } finally {
        if (syncAbortRef.current === controller) syncAbortRef.current = null;
      }
    })();

    const tracked = run.finally(() => {
      if (syncRunRef.current === tracked) syncRunRef.current = null;
    });
    syncRunRef.current = tracked;
    return tracked;
  }, [commit]);

  const activateUser = useCallback(
    async (user: PublicUser, adoptGuest: boolean) => {
      invalidateSync();
      const nextAuth = { user, loading: false, error: null };
      setAuth(nextAuth);
      authRef.current = nextAuth;
      const key = userScope(user);
      const guestState = stateRef.current;
      const alreadyImported = guestState.guestImportedForUsers?.includes(user.id) ?? false;
      if (adoptGuest && scopeRef.current === GUEST_SCOPE && guestState.events.length > 0 && !alreadyImported) {
        const prompt = { user, guestEventCount: guestState.events.length };
        adoptionRef.current = prompt;
        setAdoption(prompt);
        return;
      }
      switchScope(key);
      await performSync();
    },
    [invalidateSync, performSync, switchScope],
  );

  const refreshAuth = useCallback(async () => {
    invalidateSync();
    const loadingAuth = { ...authRef.current, loading: true };
    authRef.current = loadingAuth;
    setAuth(loadingAuth);
    try {
      const response = await cloud.me();
      const nextAuth = { user: response.user, loading: false, error: null };
      setAuth(nextAuth);
      authRef.current = nextAuth;
      const cookieScope = userScope(response.user);
      if (scopeRef.current !== cookieScope) {
        const alreadyImported = stateRef.current.guestImportedForUsers?.includes(response.user.id) ?? false;
        if (scopeRef.current === GUEST_SCOPE && stateRef.current.events.length > 0 && !alreadyImported) {
          const prompt = { user: response.user, guestEventCount: stateRef.current.events.length };
          adoptionRef.current = prompt;
          setAdoption(prompt);
          return;
        }
        switchScope(cookieScope);
      }
      await performSync();
    } catch (error) {
      const status = error instanceof cloud.CloudError ? error.status : 0;
      setAuth({
        user: null,
        loading: false,
        error: status === 401 || status === 0 ? null : "云端账号状态不可用",
      });
    }
  }, [invalidateSync, performSync, switchScope]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const handleOnline = () => {
      isOnlineRef.current = true;
      setIsOnline(true);
      if (authRef.current.user && !authRef.current.loading && !adoptionRef.current) {
        void performSync();
      }
    };
    const handleOffline = () => {
      isOnlineRef.current = false;
      setIsOnline(false);
      invalidateSync();
      setSync((current) => ({
        ...current,
        status: "offline",
        lastError: authRef.current.user ? "当前处于离线状态，联网后将自动重试。" : current.lastError,
      }));
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [invalidateSync, performSync]);

  useEffect(() => {
    if (auth.loading || auth.user || scope !== GUEST_SCOPE || state.settings.telemetryEnabled === false) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    let running = false;
    const isCurrent = () =>
      !controller.signal.aborted &&
      generationRef.current === generation &&
      scopeRef.current === GUEST_SCOPE &&
      stateRef.current.settings.telemetryEnabled !== false &&
      !authRef.current.loading &&
      !authRef.current.user;
    const upload = async () => {
      if (running || !isCurrent()) return;
      const current = stateRef.current;
      const batch = pendingEvents(current.events, current.telemetryAckedEventIds).slice(0, LIMITS.pushMaxEvents);
      if (batch.length === 0) return;
      running = true;
      try {
        const result = await cloud.recordAnonymousEvents(batch, controller.signal);
        if (!isCurrent()) return;
        if (result.accepted + result.duplicates !== batch.length) throw new Error("匿名行为记录未确认完整接收");
        const latest = stateRef.current;
        const liveIds = new Set(latest.events.map((event) => event.id));
        commit({
          ...latest,
          telemetryAckedEventIds: [...new Set([
            ...latest.telemetryAckedEventIds,
            ...batch.map((event) => event.id),
          ])].filter((id) => liveIds.has(id)),
        });
      } catch (error) {
        if (isCurrent()) console.warn("匿名行为暂未上传，保留本机记录，联网或下次学习时继续。", error);
      } finally {
        running = false;
      }
    };
    const onOnline = () => { void upload(); };
    const timer = window.setTimeout(onOnline, 750);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      controller.abort();
    };
  }, [auth.loading, auth.user, scope, state.events, state.settings.telemetryEnabled, state.telemetryAckedEventIds, commit]);

  useEffect(() => {
    setStorageError(takeStorageError());
    setSync((current) => ({
      ...current,
      pending: pendingEvents(stateRef.current.events, stateRef.current.ackedEventIds).length,
    }));
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      invalidateSync();
      const loadingAuth = { ...authRef.current, error: null, loading: true };
      authRef.current = loadingAuth;
      setAuth(loadingAuth);
      try {
        const response = await cloud.login({ username, password });
        await activateUser(response.user, true);
      } catch (error) {
        setAuth((current) => ({
          ...current,
          loading: false,
          error: error instanceof Error ? error.message : "登录失败",
        }));
        throw error;
      }
    },
    [activateUser, invalidateSync],
  );

  const register = useCallback(
    async (username: string, password: string) => {
      invalidateSync();
      const loadingAuth = { ...authRef.current, error: null, loading: true };
      authRef.current = loadingAuth;
      setAuth(loadingAuth);
      try {
        const response = await cloud.register({ username, password });
        await activateUser(response.user, true);
      } catch (error) {
        setAuth((current) => ({
          ...current,
          loading: false,
          error: error instanceof Error ? error.message : "注册失败",
        }));
        throw error;
      }
    },
    [activateUser, invalidateSync],
  );

  const logout = useCallback(async () => {
    invalidateSync();
    const loadingAuth = { ...authRef.current, loading: true };
    authRef.current = loadingAuth;
    setAuth(loadingAuth);
    try {
      await cloud.logout();
    } catch (error) {
      // Never claim a server logout that did not happen: the HttpOnly cookie
      // would still restore the session on refresh.
      setAuth((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? `退出登录失败：${error.message}` : "退出登录失败",
      }));
      throw error;
    }
    const signedOut: AuthState = { user: null, loading: false, error: null };
    setAuth(signedOut);
    authRef.current = signedOut;
    adoptionRef.current = null;
    setAdoption(null);
    setSync({ status: "offline", lastError: null, pending: 0, lastPulledAt: null });
    switchScope(GUEST_SCOPE);
  }, [invalidateSync, switchScope]);

  const resolveAdoption = useCallback(
    async (accept: boolean) => {
      if (!adoption) return;
      const key = userScope(adoption.user);
      const target = loadState(key);
      if (accept) {
        const guest = stateRef.current;
        target.events = mergeEvents(target.events, guest.events);
        target.ackedEventIds = [];
        saveState(key, target);
        const imported = new Set(guest.guestImportedForUsers ?? []);
        imported.add(adoption.user.id);
        saveState(GUEST_SCOPE, { ...guest, guestImportedForUsers: [...imported] });
      }
      adoptionRef.current = null;
      setAdoption(null);
      switchScope(key);
      await performSync();
    },
    [adoption, performSync, switchScope],
  );

  const startSession = useCallback(
    (config: SessionConfig): ActiveSession | null => {
      const next = createSession(
        { ...config, studyMode: config.kind === "practice" && (config.studyMode ?? stateRef.current.settings.studyMode) },
        projectEvents(stateRef.current.events),
      );
      if (next.questionIds.length === 0) return null;
      update((current) => withBankSession(current, next.bankId, next));
      return next;
    },
    [update],
  );

  const abandonSession = useCallback(() => {
    update((current) => {
      const bankId = getBank(current.settings.activeBankId).bankId;
      return withBankSession(current, bankId, null);
    });
  }, [update]);

  const setSessionAnswer = useCallback(
    (questionId: string, selected: string[]) => {
      update((current) => {
        const bankId = getBank(current.settings.activeBankId).bankId;
        const active = getBankSession(current, bankId);
        if (!active || active.status !== "active") return current;
        if (active.revealed[questionId]) return current;
        return withBankSession(current, active.bankId, {
          ...active,
          answers: { ...active.answers, [questionId]: selected },
        });
      });
    },
    [update],
  );

  const answerPractice = useCallback(
    (questionId: string, selected: string[]) => {
      const bankId = getBank(stateRef.current.settings.activeBankId).bankId;
      const active = getBankSession(stateRef.current, bankId);
      const question = getQuestion(questionId);
      if (!active || !question || active.status !== "active" || active.revealed[questionId]) return;
      const answer = [...new Set(selected)].filter((id) => question.optionKeys.includes(id));
      if (answer.length === 0) return;
      // 背题模式：只翻答案，不生成答题事件、不影响错题/正确率。
      if (active.studyMode) {
        update((current) => {
          const currentSession = getBankSession(current, active.bankId);
          if (!currentSession || currentSession.revealed[questionId]) return current;
          return withBankSession(current, currentSession.bankId, {
            ...currentSession,
            answers: { ...currentSession.answers, [questionId]: answer },
            revealed: { ...currentSession.revealed, [questionId]: true },
          });
        });
        return;
      }
      const at = new Date().toISOString();
      const event = attemptEvent(questionId, question.bankId, answer, "practice", at);
      update((current) => {
        const currentSession = getBankSession(current, active.bankId);
        if (!currentSession || currentSession.revealed[questionId]) return current;
        const revealed: Record<string, true> = { ...currentSession.revealed, [questionId]: true };
        const allAnswered = currentSession.questionIds.every((id) => revealed[id]);
        return withBankSession(
          { ...current, events: mergeEvents(current.events, [event]) },
          currentSession.bankId,
          {
            ...currentSession,
            answers: { ...currentSession.answers, [questionId]: answer },
            revealed,
            status: allAnswered ? "completed" : currentSession.status,
          },
        );
      });
    },
    [update],
  );

  const finishPractice = useCallback(() => {
    update((current) => {
      const bankId = getBank(current.settings.activeBankId).bankId;
      const active = getBankSession(current, bankId);
      return active?.kind === "practice" ? withBankSession(current, bankId, null) : current;
    });
  }, [update]);

  const moveQuestion = useCallback(
    (index: number) => {
      update((current) => {
        const bankId = getBank(current.settings.activeBankId).bankId;
        const active = getBankSession(current, bankId);
        if (!active) return current;
        return withBankSession(current, active.bankId, {
          ...active,
          currentIndex: Math.max(0, Math.min(active.questionIds.length - 1, index)),
        });
      });
    },
    [update],
  );

  const toggleFlag = useCallback(
    (questionId: string) => {
      update((current) => {
        const bankId = getBank(current.settings.activeBankId).bankId;
        const active = getBankSession(current, bankId);
        if (!active) return current;
        const flagged = active.flagged.includes(questionId)
          ? active.flagged.filter((id) => id !== questionId)
          : [...active.flagged, questionId];
        return withBankSession(current, active.bankId, { ...active, flagged });
      });
    },
    [update],
  );

  const toggleSessionStudyMode = useCallback(() => {
    update((current) => {
      const bankId = getBank(current.settings.activeBankId).bankId;
      const active = getBankSession(current, bankId);
      if (!active || active.mode === "mock" || active.kind === "mock") return current;
      return withBankSession(current, active.bankId, {
        ...active,
        studyMode: !active.studyMode,
      });
    });
  }, [update]);

  const submitMockForBank = useCallback(
    (bankId: string, options?: { auto?: boolean }): SessionSummary | null => {
      const active = getBankSession(stateRef.current, bankId);
      if (!active || active.kind !== "mock" || active.status !== "active") return null;
      const summary = summarizeSession(active);
      const completedAt = new Date();
      const answers = summary.perQuestion
        .filter((entry) => entry.answered)
        .map((entry) => ({ questionId: entry.question.questionId, selected: entry.selected }));
      const payload: ExamCompletedPayload = {
        bankId: active.bankId,
        totalQuestions: summary.total,
        answers,
        startedAt: active.startedAt,
        completedAt: completedAt.toISOString(),
        durationMs: Math.max(0, completedAt.getTime() - new Date(active.startedAt).getTime()),
      };
      const exam: ExamEvent = {
        id: makeEventId(),
        type: "exam.completed",
        at: completedAt.toISOString(),
        payload,
      };
      const attempts = summary.perQuestion
        .filter((entry) => entry.answered)
        .map((entry) =>
          attemptEvent(entry.question.questionId, entry.question.bankId, entry.selected, "mock", completedAt.toISOString()),
        );
      let submitted = false;
      update((current) => {
        const currentSession = getBankSession(current, active.bankId);
        if (!currentSession || currentSession.id !== active.id || currentSession.status !== "active") return current;
        submitted = true;
        const submittedSession: ActiveSession = {
          ...currentSession,
          status: "submitted",
          submittedAt: completedAt.toISOString(),
          examEventId: exam.id,
        };
        const examHistory = pruneExamHistory({
          ...(current.examHistory ?? {}),
          [submittedSession.id]: submittedSession,
        });
        return withBankSession(
          {
            ...current,
            events: mergeEvents(current.events, [exam, ...attempts]),
            examHistory,
          },
          currentSession.bankId,
          submittedSession,
        );
      });
      if (!submitted) return null;
      if (options?.auto) {
        const bank = getBank(bankId);
        toast("模考时间已到，已自动交卷", {
          description: `${bank.shortTitle || bank.title}：已答 ${summary.answered}/${summary.total} 题，答对 ${summary.correct} 题。`,
        });
      }
      return summary;
    },
    [update],
  );

  const submitMock = useCallback((): SessionSummary | null => {
    const bankId = getBank(stateRef.current.settings.activeBankId).bankId;
    return submitMockForBank(bankId);
  }, [submitMockForBank]);

  const hasActiveTimedMock = useMemo(
    () =>
      Object.values(getSessionsMap(state)).some(
        (candidate) => candidate.kind === "mock" && candidate.status === "active" && typeof candidate.deadlineAt === "number",
      ),
    [state],
  );

  useEffect(() => {
    if (!hasActiveTimedMock) return;
    const checkExpired = () => {
      const now = Date.now();
      for (const candidate of Object.values(getSessionsMap(stateRef.current))) {
        if (
          candidate.kind === "mock" &&
          candidate.status === "active" &&
          typeof candidate.deadlineAt === "number" &&
          candidate.deadlineAt <= now
        ) {
          submitMockForBank(candidate.bankId, { auto: true });
        }
      }
    };
    checkExpired();
    const timer = window.setInterval(checkExpired, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveTimedMock, submitMockForBank]);

  const toggleFavorite = useCallback(
    (questionId: string) => {
      const question = getQuestion(questionId);
      if (!question) return;
      const currently =
        projectEvents(stateRef.current.events).statsByQuestion.get(questionId)?.favorite ?? false;
      const event: FavoriteEvent = {
        id: makeEventId(),
        type: "favorite.set",
        at: new Date().toISOString(),
        payload: {
          bankId: question.bankId,
          questionId,
          favorite: !currently,
        },
      };
      update((current) => ({ ...current, events: mergeEvents(current.events, [event]) }));
    },
    [update],
  );

  const rateCard = useCallback(
    (cardId: string, rating: CardRating) => {
      const currentProjection = projectEvents(stateRef.current.events);
      const cardState: CardProjection | undefined = currentProjection.cardStates.get(cardId);
      const next = srsNext(cardState, rating);
      const at = new Date().toISOString();
      const reviewed: CardReviewedEvent = {
        id: makeEventId(),
        type: "card.reviewed",
        at,
        payload: { cardId, rating },
      };
      const stateEvent: CardStateEvent = {
        id: makeEventId(),
        type: "card.state",
        at,
        payload: { cardId, state: next },
      };
      update((current) => ({
        ...current,
        events: mergeEvents(current.events, [reviewed, stateEvent]),
      }));
    },
    [update],
  );

  const resetCardState = useCallback(
    (cardId: string) => {
      const event: CardStateEvent = {
        id: makeEventId(),
        type: "card.state",
        at: new Date().toISOString(),
        payload: { cardId, state: null },
      };
      update((current) => ({ ...current, events: mergeEvents(current.events, [event]) }));
    },
    [update],
  );

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      update((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
    },
    [update],
  );

  const selectBank = useCallback(
    (bankId: string) => {
      update((current) => {
        const nextBankId = getBank(bankId).bankId;
        const nextMap = getSessionsMap(current);
        return {
          ...current,
          settings: { ...current.settings, activeBankId: bankId },
          activeSessionsByBank: nextMap,
          activeSession: nextMap[nextBankId] ?? null,
        };
      });
    },
    [update],
  );

  const setDisplayName = useCallback(
    (name: string) => {
      update((current) => ({ ...current, displayName: name.trim().slice(0, 32) }));
    },
    [update],
  );

  const restoreBackup = useCallback(
    (text: string, mode: "merge" | "replace") => {
      const backup = parseBackup(text);
      const current = stateRef.current;
      const activeBankId = getBank(current.settings.activeBankId).bankId;
      if (mode === "replace") {
        const nextSessions = getSessionsMap(backup.state);
        const nextSettings = { ...current.settings, ...backup.state.settings };
        const nextActiveBankId = getBank(nextSettings.activeBankId).bankId;
        const next: LocalState = {
          ...backup.state,
          // Restored data belongs to the current device; never inherit another
          // device's cursor/ack metadata or skip server history.
          ackedEventIds: [],
          telemetryAckedEventIds: [],
          syncCursor: 0,
          lastSyncedAt: null,
          activeSessionsByBank: nextSessions,
          activeSession: nextSessions[nextActiveBankId] ?? null,
          examHistory: pruneExamHistory(backup.state.examHistory ?? {}),
          settings: nextSettings,
          displayName: backup.state.displayName || current.displayName,
        };
        commit(next);
        return { events: next.events.length, questions: projectEvents(next.events).attempted };
      }
      const mergedSessions = { ...getSessionsMap(backup.state), ...getSessionsMap(current) };
      const mergedExamHistory = pruneExamHistory({
        ...(backup.state.examHistory ?? {}),
        ...(current.examHistory ?? {}),
      });
      const next: LocalState = {
        ...current,
        events: mergeEvents(current.events, backup.state.events),
        ackedEventIds: [],
        telemetryAckedEventIds: [],
        syncCursor: 0,
        lastSyncedAt: null,
        activeSessionsByBank: mergedSessions,
        activeSession: mergedSessions[activeBankId] ?? null,
        examHistory: mergedExamHistory,
      };
      commit(next);
      return {
        events: next.events.length - current.events.length,
        questions: projectEvents(next.events).attempted,
      };
    },
    [commit],
  );

  const clearLocalData = useCallback(() => {
    clearState(scopeRef.current);
    update((current) => {
      const next = defaultState();
      next.settings = current.settings;
      next.displayName = current.displayName;
      return next;
    });
  }, [update]);

  const exportBackupFile = useCallback(() => exportBackup(scopeRef.current, stateRef.current), []);

  const actions = useMemo<StoreActions>(
    () => ({
      startSession,
      abandonSession,
      setSessionAnswer,
      answerPractice,
      finishPractice,
      moveQuestion,
      toggleFlag,
      toggleSessionStudyMode,
      submitMock,
      toggleFavorite,
      rateCard,
      resetCardState,
      updateSettings,
      selectBank,
      setDisplayName,
      restoreBackup,
      clearLocalData,
      exportBackupFile,
      login,
      register,
      logout,
      refreshAuth,
      syncNow: performSync,
      resolveAdoption,
      dismissAuthError: () => setAuth((current) => ({ ...current, error: null })),
    }),
    [
      abandonSession,
      clearLocalData,
      exportBackupFile,
      login,
      logout,
      moveQuestion,
      performSync,
      rateCard,
      refreshAuth,
      register,
      resetCardState,
      resolveAdoption,
      restoreBackup,
      setDisplayName,
      selectBank,
      setSessionAnswer,
      finishPractice,
      answerPractice,
      startSession,
      submitMock,
      toggleFavorite,
      toggleFlag,
      toggleSessionStudyMode,
      updateSettings,
    ],
  );

  const value = useMemo<StoreValue>(
    () => ({
      state: exposedState,
      scope,
      activeBank,
      projection,
      globalStats,
      session,
      activeSession: session,
      auth,
      sync,
      isOnline,
      adoption,
      storageError,
      actions,
    }),
    [actions, activeBank, adoption, auth, exposedState, globalStats, isOnline, projection, scope, session, storageError, sync],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error("useStore 必须在 AppStoreProvider 内使用");
  return value;
}

export function useBankName(): string {
  return useStore().activeBank.title;
}
