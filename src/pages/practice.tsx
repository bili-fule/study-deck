import { useEffect, useMemo, useRef, useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowLeftLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiBookOpenLine,
  RiBookReadLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiEditLine,
  RiErrorWarningLine,
  RiEyeLine,
  RiFileCopyLine,
  RiFlagFill,
  RiFlagLine,
  RiFocus3Line,
  RiKeyboardLine,
  RiLayoutGridLine,
  RiLightbulbFlashLine,
  RiListOrdered,
  RiPlayCircleLine,
  RiRefreshLine,
  RiShuffleLine,
  RiSparklingLine,
  RiStarFill,
  RiStarLine,
  RiTrophyLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Radio, RadioGroup } from "@/components/base/radio/radio";
import { Select, SelectItem } from "@/components/base/select/select";
import { Input } from "@/components/base/input/input";
import { Chip } from "@/components/base/badges/chip";
import { Drawer, DrawerBody, DrawerHeader } from "@/components/base/drawer/drawer";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { useStore } from "@/store/app-store";
import { cardsForBank, getBank, getQuestion } from "@/lib/bank";
import { formatOfficialAnswer, getSmartExplanation, isCodeQuestion } from "@/lib/format";
import { navigate, routeQuery } from "@/lib/router";
import { isCorrect, percent } from "@/lib/scoring";
import { useKeyboardShortcuts, type ShortcutHandlers } from "@/lib/shortcuts";
import type { ActiveSession, Bank, BankChapter, BankQuestion } from "@/lib/types";
import { EmptyState, Panel, PageHeader } from "@/ui/common";
import { cx } from "@/utils/cx";

const QUESTION_LIST_PAGE_SIZE = 50;
const CHAPTER_COLLAPSE_THRESHOLD = 8;
const SHARE_TEXT = "分享一个考前刷题网站，打开就能刷：https://st.xmfu.cn（26级 FULIE 制作）";

const SHORTCUT_ITEMS: Array<{ keys: string[]; label: string }> = [
  { keys: ["A–F", "1–6"], label: "单选 / 多选：选择对应选项" },
  { keys: ["T", "Y", "1"], label: "判断题：选「对」" },
  { keys: ["N", "2"], label: "判断题：选「错」" },
  { keys: ["Enter"], label: "多选题：提交答案" },
  { keys: ["←", "→"], label: "上一题 / 下一题" },
  { keys: ["S"], label: "收藏 / 取消收藏本题" },
  { keys: ["G"], label: "打开 / 关闭题卡" },
  { keys: ["?"], label: "打开快捷键说明" },
  { keys: ["Esc"], label: "关闭弹窗或题卡" },
];

function openAboutModal() {
  window.dispatchEvent(new CustomEvent("studydeck:open-about"));
}

function openBankPicker() {
  window.dispatchEvent(new CustomEvent("studydeck:open-bank-picker"));
}

function blurActiveElement() {
  (document.activeElement as HTMLElement | null)?.blur();
}

function bankPreservesLineBreaks(bank: Bank): boolean | undefined {
  return (bank as Bank & { preserveLineBreaks?: boolean }).preserveLineBreaks;
}

async function copyShareText() {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(SHARE_TEXT);
    } else {
      const area = document.createElement("textarea");
      area.value = SHARE_TEXT;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    toast.success("已复制分享文案", { description: "发给室友打开就能一起刷。" });
  } catch {
    toast.error("复制失败", { description: "请手动复制链接：https://st.xmfu.cn" });
  }
}

function getActiveBankSession(session: ActiveSession | null, bankId: string): ActiveSession | null {
  if (!session || session.status !== "active" || session.bankId !== bankId) return null;
  return session;
}

function countSessionAnswered(session: ActiveSession): number {
  if (session.kind === "practice") {
    return Object.keys(session.revealed).length;
  }
  return Object.values(session.answers).filter((ids) => ids.length > 0).length;
}

function hasSessionProgress(session: ActiveSession): boolean {
  if (session.kind === "mock" || session.mode === "mock") return true;
  if (Object.keys(session.revealed).length > 0) return true;
  return Object.values(session.answers).some((ids) => ids.length > 0);
}

function findJudgmentOption(question: BankQuestion, wantTrue: boolean) {
  const matcher = wantTrue ? /^(对|正确|true|√|yes|是)$/i : /^(错|错误|false|×|no|否)$/i;
  return question.options.find((opt) => matcher.test(opt.text.trim())) ?? question.options[wantTrue ? 0 : 1];
}

interface PendingConfirm {
  title: string;
  description: string;
  body?: string;
  confirmLabel: string;
  confirmVariant?: "primary" | "danger";
  onConfirm: () => void;
  onCancel?: () => void;
}

function SessionConfirmModal({
  pending,
  onClose,
}: {
  pending: PendingConfirm | null;
  onClose: () => void;
}) {
  return (
    <Modal
      isOpen={Boolean(pending)}
      onOpenChange={(open) => {
        if (!open) {
          pending?.onCancel?.();
          onClose();
        }
      }}
      size="sm"
    >
      <ModalHeader title={pending?.title ?? ""} description={pending?.description} />
      {pending?.body ? (
        <ModalBody>
          <p className="text-body-2-regular text-text-secondary">{pending.body}</p>
        </ModalBody>
      ) : null}
      <ModalFooter>
        <Button
          variant="secondary"
          onClick={() => {
            pending?.onCancel?.();
            onClose();
          }}
        >
          取消
        </Button>
        <Button
          variant={pending?.confirmVariant ?? "primary"}
          onClick={() => {
            const action = pending?.onConfirm;
            onClose();
            action?.();
          }}
        >
          {pending?.confirmLabel ?? "确认"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function ShortcutsHelpModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="sm"
    >
      <ModalHeader title="键盘快捷键" description="仅在电脑端且未聚焦输入框时生效。" />
      <ModalBody>
        <dl className="divide-y divide-separator-border">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
              <dt className="text-body-2-regular text-text-secondary">{item.label}</dt>
              <dd className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <kbd
                    key={key}
                    className="inline-flex min-w-6 items-center justify-center rounded-md border border-border-button-default bg-background-secondary-default px-1.5 py-0.5 font-mono text-caption-2-semibold text-text-primary"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </ModalBody>
      <ModalFooter>
        <Button size="small" onClick={onClose}>
          知道了
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function ExplanationBlock({
  question,
  compact = false,
}: {
  question: BankQuestion;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const info = useMemo(() => getSmartExplanation(question), [question]);

  useEffect(() => {
    setExpanded(false);
  }, [question.questionId]);

  if (info.kind === "none") {
    return (
      <p className={cx("text-caption-1-medium text-text-tertiary", compact ? "mt-2" : "mt-3")}>
        本题暂无官方解析
      </p>
    );
  }

  if (info.kind === "duplicate" && !expanded) {
    return (
      <div className={compact ? "mt-2" : "mt-3"}>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-background-secondary-default px-2.5 py-1 text-caption-1-medium text-text-secondary transition-colors hover:bg-background-tertiary-default hover:text-text-primary"
        >
          <span>原解析与题干高度重复 · 展开查看</span>
          <RiArrowDownSLine className="size-3.5" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className={compact ? "mt-2" : "mt-3"}>
      <p
        className={cx(
          "whitespace-pre-line",
          compact ? "text-caption-1-medium text-text-secondary" : "text-body-2-regular text-text-primary",
        )}
      >
        <strong>官方解析：</strong>
        {info.text}
      </p>
      {info.kind === "duplicate" ? (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="mt-1 inline-flex cursor-pointer items-center gap-0.5 text-caption-1-medium text-text-tertiary hover:text-text-secondary"
        >
          <span>收起解析</span>
          <RiArrowUpSLine className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

type QuickModeKey = "random" | "adaptive" | "mistakes" | "favorites";

const QUICK_MODES: ReadonlyArray<{
  mode: QuickModeKey;
  title: string;
  description: string;
  icon: typeof RiShuffleLine;
  tone: string;
  count: (collected: number) => number;
}> = [
  {
    mode: "random",
    title: "随机练习",
    description: "打乱顺序抽 20 题，不重复。",
    icon: RiShuffleLine,
    tone: "bg-status-lime-background text-status-lime-text",
    count: (collected: number) => Math.min(20, collected),
  },
  {
    mode: "adaptive",
    title: "智能加权",
    description: "优先抽新题、错题和久未复习的题。",
    icon: RiSparklingLine,
    tone: "bg-status-purple-background text-status-purple-text",
    count: (collected: number) => Math.min(20, collected),
  },
  {
    mode: "mistakes",
    title: "错题重练",
    description: "只刷最近答错的题，答对自动移出。",
    icon: RiErrorWarningLine,
    tone: "bg-status-rose-background text-status-rose-text",
    count: (collected: number) => collected,
  },
  {
    mode: "favorites",
    title: "收藏练习",
    description: "集中回看加过星标的题目。",
    icon: RiStarLine,
    tone: "bg-status-orange-background text-status-orange-text",
    count: (collected: number) => collected,
  },
];

export function PracticeSetupPage({ route }: { route: string }) {
  const { projection, session, actions, activeBank } = useStore();
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [chaptersExpanded, setChaptersExpanded] = useState(false);
  const query = routeQuery(route);
  const unansweredCount = Math.max(0, activeBank.collected - projection.attempted);
  const ongoing = getActiveBankSession(session, activeBank.bankId);
  const activeMock = ongoing?.kind === "mock" ? ongoing : null;

  useEffect(() => {
    setChaptersExpanded(false);
  }, [activeBank.bankId]);

  function confirmStart(nextTitle: string, run: () => void, onCancel?: () => void) {
    if (!ongoing || !hasSessionProgress(ongoing)) {
      run();
      return;
    }
    const isMock = ongoing.kind === "mock" || ongoing.mode === "mock";
    const answered = countSessionAnswered(ongoing);
    setPendingConfirm({
      title: isMock ? "覆盖进行中的模拟考试？" : "覆盖当前练习进度？",
      description: isMock
        ? `你正在进行「${ongoing.title}」（已作答 ${answered}/${ongoing.questionIds.length} 题），开启「${nextTitle}」会直接放弃本场考试。`
        : `当前有未完成的「${ongoing.title}」（已作答 ${answered}/${ongoing.questionIds.length} 题），开启「${nextTitle}」将替换当前会话。`,
      body: isMock ? "放弃后本场模考不会生成成绩单。" : "你已提交的做题记录与错题/收藏仍会保留。",
      confirmLabel: isMock ? "放弃模考并开始" : "确认覆盖并开始",
      confirmVariant: isMock ? "danger" : "primary",
      onConfirm: run,
      onCancel,
    });
  }

  const chapterRows = useMemo(
    () =>
      activeBank.chapters.map((chapter) => {
        const questions = activeBank.questions.filter((question) => question.chapterId === chapter.chapterId);
        const attempted = questions.filter((question) => (projection.statsByQuestion.get(question.questionId)?.attempts ?? 0) > 0).length;
        const correct = questions.reduce((sum, question) => sum + (projection.statsByQuestion.get(question.questionId)?.correct ?? 0), 0);
        const attempts = questions.reduce((sum, question) => sum + (projection.statsByQuestion.get(question.questionId)?.attempts ?? 0), 0);
        return { chapter, attempted, total: questions.length, accuracy: attempts ? percent(correct, attempts) : 0 };
      }),
    [activeBank, projection.statsByQuestion],
  );

  function startSequential(chapter?: BankChapter, onCancel?: () => void, studyMode = false) {
    const baseTitle = studyMode ? "背题速览" : "顺序练习";
    const title = chapter ? `${baseTitle} · ${chapter.title}` : baseTitle;
    const count = chapter ? chapter.questionCount : activeBank.collected;
    if (count === 0) {
      toast.error("无法开始练习", { description: "题库为空。" });
      onCancel?.();
      return;
    }
    confirmStart(
      title,
      () => {
        const created = actions.startSession({
          kind: "practice",
          mode: "chapter",
          bankId: activeBank.bankId,
          chapterId: chapter?.chapterId,
          count,
          resume: true,
          studyMode,
          title,
        });
        if (!created) {
          toast.error("无法开始练习", { description: "题库为空。" });
          return;
        }
        navigate("/session");
      },
      onCancel,
    );
  }

  function startUnanswered(chapter?: BankChapter, onCancel?: () => void) {
    const chapterQuestions = chapter
      ? activeBank.questions.filter((question) => question.chapterId === chapter.chapterId)
      : activeBank.questions;
    const remaining = chapterQuestions.filter(
      (question) => (projection.statsByQuestion.get(question.questionId)?.attempts ?? 0) === 0,
    ).length;
    if (remaining === 0) {
      toast.info(chapter ? "该章节已全部作答" : "本题库已全部作答");
      if (onCancel) onCancel();
      else navigate("/practice");
      return;
    }
    const title = chapter ? `只刷未做 · ${chapter.title}` : "只刷未做";
    confirmStart(
      title,
      () => {
        const created = actions.startSession({
          kind: "practice",
          mode: "unanswered",
          bankId: activeBank.bankId,
          chapterId: chapter?.chapterId,
          count: chapterQuestions.length,
          title,
          studyMode: false,
        });
        if (!created) {
          toast.info(chapter ? "该章节已全部作答" : "本题库已全部作答");
          navigate("/practice");
          return;
        }
        navigate("/session");
      },
      onCancel,
    );
  }

  function startQuick(item: (typeof QUICK_MODES)[number], chapter?: BankChapter, onCancel?: () => void) {
    const chapterQuestions = chapter
      ? activeBank.questions.filter((question) => question.chapterId === chapter.chapterId)
      : activeBank.questions;
    const chapterIdSet = new Set(chapterQuestions.map((question) => question.questionId));
    const pool =
      item.mode === "mistakes"
        ? projection.wrongQuestionIds.filter((id) => chapterIdSet.has(id)).length
        : item.mode === "favorites"
          ? projection.favoriteQuestionIds.filter((id) => chapterIdSet.has(id)).length
          : chapterQuestions.length;
    if (pool === 0) {
      toast.error(item.mode === "favorites" ? "还没有收藏的题目" : item.mode === "mistakes" ? "还没有错题" : "没有可练习的题目", {
        description: chapter
          ? `「${chapter.title}」下暂无符合条件的题目。`
          : item.mode === "favorites"
            ? "练习时点星标即可收藏。"
            : "先做几道题，答错的会自动进入错题本。",
      });
      onCancel?.();
      return;
    }
    const title = chapter ? `${item.title} · ${chapter.title}` : item.title;
    confirmStart(
      title,
      () => {
        const created = actions.startSession({
          kind: "practice",
          mode: item.mode,
          bankId: activeBank.bankId,
          chapterId: chapter?.chapterId,
          count: item.count(pool),
          studyMode: false,
          title,
        });
        if (!created) {
          toast.error("无法开始练习");
          return;
        }
        navigate("/session");
      },
      onCancel,
    );
  }

  // 支持 ?mode=...(&chapter=...) 直达对应练习模式（含错题/收藏按章筛选）。
  useEffect(() => {
    const rawMode = query.get("mode");
    if (!rawMode) return;
    const mode = rawMode === "wrong" ? "mistakes" : rawMode === "favorite" ? "favorites" : rawMode;
    const chapterParam = query.get("chapter");
    const chapter = chapterParam ? activeBank.chapters.find((item) => item.chapterId === chapterParam) : undefined;
    const clearQuery = () => navigate("/practice");
    if (mode === "chapter") {
      startSequential(chapter, clearQuery, false);
      return;
    }
    if (mode === "study") {
      startSequential(chapter, clearQuery, true);
      return;
    }
    if (mode === "unanswered") {
      startUnanswered(chapter, clearQuery);
      return;
    }
    const item = QUICK_MODES.find((entry) => entry.mode === mode);
    if (item) startQuick(item, chapter, clearQuery);
    else clearQuery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  const canCollapseChapters = chapterRows.length > CHAPTER_COLLAPSE_THRESHOLD;
  const showChapterList = !canCollapseChapters || chaptersExpanded;
  const finishedChapterCount = chapterRows.filter((row) => row.total > 0 && row.attempted >= row.total).length;
  const bankProgressPct = percent(projection.attempted, activeBank.collected);

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Practice"
        title="开始练习"
        description={
          <span className="flex flex-col gap-2">
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="text-body-2-semibold text-text-primary">{activeBank.title}</span>
              <button
                type="button"
                onClick={openBankPicker}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 py-1 text-caption-1-semibold text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary"
              >
                <span>切换题库</span>
                <RiArrowDownSLine className="size-3.5" aria-hidden />
              </button>
            </span>
            <span>单选/判断点选即判分，多选提交后判分；答题时也可随时切到背题模式。</span>
          </span>
        }
        actions={
          <Button variant="secondary" onClick={() => navigate("/mock")}>
            模拟考试
          </Button>
        }
      />

      {/* 层 1：顶部主卡 */}
      {ongoing ? (
        <Panel className="flex flex-col gap-4 border-accent-200 bg-accent-50/60 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0">
            <span className="text-caption-1-semibold text-accent-700">{activeMock ? "模考进行中" : "继续上次练习"}</span>
            <h2 className="mt-1 truncate text-title-3-semibold text-text-primary">{ongoing.title}</h2>
            <p className="mt-1 text-body-2-regular text-text-secondary tabular">
              当前第 {ongoing.currentIndex + 1}/{ongoing.questionIds.length} 题 · 已作答 {countSessionAnswered(ongoing)} 题
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button leadingIcon={RiPlayCircleLine} onClick={() => navigate(activeMock ? "/exam" : "/session")}>
              {activeMock ? "继续模考" : "继续练习"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const isMock = Boolean(activeMock);
                setPendingConfirm({
                  title: isMock ? "放弃本场模拟考试？" : "放弃当前练习进度？",
                  description: isMock
                    ? `确认放弃「${ongoing.title}」吗？放弃后不会生成成绩单。`
                    : `确认结束「${ongoing.title}」吗？当前已作答 ${countSessionAnswered(ongoing)}/${ongoing.questionIds.length} 题。`,
                  body: isMock ? undefined : "已提交的做题记录与错题/收藏仍会保留。",
                  confirmLabel: "确认放弃",
                  confirmVariant: "danger",
                  onConfirm: () => {
                    actions.abandonSession();
                    toast.success("已结束当前进度");
                  },
                });
              }}
            >
              放弃
            </Button>
          </div>
        </Panel>
      ) : (
        <Panel className="flex flex-col gap-4 border-accent-200/80 bg-accent-50/40 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0 flex-1">
            <h2 className="text-title-2-semibold text-text-primary">
              {unansweredCount > 0 ? "开始刷未做题" : "本题库已全部刷完"}
            </h2>
            <p className="mt-1 text-body-2-regular text-text-secondary tabular">
              已练 {projection.attempted}/{activeBank.collected} 题（{bankProgressPct}%）
              {unansweredCount > 0 ? ` · 剩余 ${unansweredCount} 题未做` : " · 可随时重刷或按错题复习"}
            </p>
            <div className="mt-3 h-1.5 max-w-md overflow-hidden rounded-full bg-background-tertiary-default">
              <div className="h-full rounded-full bg-accent-600 transition-[width] duration-300" style={{ width: `${bankProgressPct}%` }} />
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {unansweredCount > 0 ? (
              <Button leadingIcon={RiPlayCircleLine} onClick={() => startUnanswered()}>
                开始刷未做题（{unansweredCount}）
              </Button>
            ) : (
              <Button leadingIcon={RiRefreshLine} onClick={() => startSequential()}>
                从头顺序复习
              </Button>
            )}
          </div>
        </Panel>
      )}

      {/* 层 2：场景化模式网格 */}
      <section aria-label="练习模式" className="flex flex-col gap-3">
        <h2 className="text-title-3-semibold text-text-primary">选择练习模式</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => startSequential(undefined, undefined, false)}
            className="group flex cursor-pointer flex-col items-start rounded-2xl border border-border-button-default bg-background-primary-default p-4 text-start transition-[border-color,box-shadow] hover:border-border-button-hover hover:shadow-md"
          >
            <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-accent-50 text-accent-700">
              <RiListOrdered className="size-5" aria-hidden />
            </span>
            <span className="text-body-semibold text-text-primary">顺序练习</span>
            <span className="mt-1 text-body-2-regular text-text-secondary">按章节顺序刷，自动从断点继续。</span>
            <span className="mt-auto pt-3 text-caption-1-semibold text-text-tertiary tabular">
              已练 {projection.attempted}/{activeBank.collected} 题
            </span>
          </button>

          <button
            type="button"
            onClick={() => startUnanswered()}
            className="group flex cursor-pointer flex-col items-start rounded-2xl border border-border-button-default bg-background-primary-default p-4 text-start transition-[border-color,box-shadow] hover:border-border-button-hover hover:shadow-md"
          >
            <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-status-cyan-background text-status-cyan-text">
              <RiFocus3Line className="size-5" aria-hidden />
            </span>
            <span className="text-body-semibold text-text-primary">只刷未做</span>
            <span className="mt-1 text-body-2-regular text-text-secondary">跳过已做题目，专攻还没刷过的新题。</span>
            <span className="mt-auto pt-3 text-caption-1-semibold text-text-tertiary tabular">
              {unansweredCount > 0 ? `剩余 ${unansweredCount} 题` : "已全部作答"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => startSequential(undefined, undefined, true)}
            className="group flex cursor-pointer flex-col items-start rounded-2xl border border-border-button-default bg-background-primary-default p-4 text-start transition-[border-color,box-shadow] hover:border-border-button-hover hover:shadow-md"
          >
            <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
              <RiBookReadLine className="size-5" aria-hidden />
            </span>
            <span className="text-body-semibold text-text-primary">背题速览</span>
            <span className="mt-1 text-body-2-regular text-text-secondary">直接展示答案与解析，不计入统计。</span>
            <span className="mt-auto pt-3 text-caption-1-semibold text-text-tertiary tabular">共 {activeBank.collected} 题</span>
          </button>

          {QUICK_MODES.map((item) => {
            const Icon = item.icon;
            const meta =
              item.mode === "mistakes"
                ? `${projection.wrongQuestionIds.length} 题待重练`
                : item.mode === "favorites"
                  ? `${projection.favoriteQuestionIds.length} 题已收藏`
                  : `共 ${activeBank.collected} 题`;
            return (
              <button
                key={item.mode}
                type="button"
                onClick={() => startQuick(item)}
                className="group flex cursor-pointer flex-col items-start rounded-2xl border border-border-button-default bg-background-primary-default p-4 text-start transition-[border-color,box-shadow] hover:border-border-button-hover hover:shadow-md"
              >
                <span className={cx("mb-3 flex size-10 items-center justify-center rounded-xl", item.tone)}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="text-body-semibold text-text-primary">{item.title}</span>
                <span className="mt-1 text-body-2-regular text-text-secondary">{item.description}</span>
                <span className="mt-auto pt-3 text-caption-1-semibold text-text-tertiary tabular">{meta}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 层 3：章节列表 */}
      <Panel className="flex flex-col gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-title-3-semibold text-text-primary">按章节练习</h2>
            <p className="mt-0.5 text-caption-1-medium text-text-tertiary tabular">
              共 {chapterRows.length} 个章节 · 已完成 {finishedChapterCount} 章
            </p>
          </div>
          {canCollapseChapters ? (
            <Button
              size="small"
              variant="secondary"
              trailingIcon={chaptersExpanded ? RiArrowUpSLine : RiArrowDownSLine}
              onClick={() => setChaptersExpanded((prev) => !prev)}
            >
              {chaptersExpanded ? "收起章节" : `展开全部 ${chapterRows.length} 个章节`}
            </Button>
          ) : null}
        </div>
        {showChapterList ? (
          <div className="flex flex-col divide-y divide-separator-border">
            {chapterRows.map((row) => (
              <button
                key={row.chapter.chapterId}
                type="button"
                className="group flex cursor-pointer items-center gap-3 py-3 text-start"
                onClick={() => startSequential(row.chapter, undefined, false)}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-700">
                  <RiBookOpenLine className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-2-semibold text-text-primary">{row.chapter.title}</span>
                  <span className="mt-0.5 block text-caption-1-medium text-text-tertiary tabular">
                    {row.attempted}/{row.total} 题{row.attempted > 0 ? ` · ${row.accuracy}% 正确` : ""}
                    {row.attempted >= row.total && row.total > 0 ? " · 已练完，点击从头回看" : ""}
                  </span>
                </span>
                <span className="hidden w-28 shrink-0 sm:block">
                  <span className="block h-1.5 overflow-hidden rounded-full bg-background-tertiary-default">
                    <span
                      className="block h-full rounded-full bg-accent-500"
                      style={{ width: `${percent(row.attempted, row.total)}%` }}
                    />
                  </span>
                </span>
                <RiArrowRightLine className="size-4 shrink-0 text-text-tertiary transition-transform group-hover:translate-x-0.5" aria-hidden />
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setChaptersExpanded(true)}
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-border-button-default bg-background-secondary-default/60 py-3 text-body-2-medium text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary"
          >
            <span>展开全部 {chapterRows.length} 个章节</span>
            <RiArrowDownSLine className="size-4" aria-hidden />
          </button>
        )}
      </Panel>

      <SessionConfirmModal pending={pendingConfirm} onClose={() => setPendingConfirm(null)} />
    </div>
  );
}

export function PracticeSessionPage() {
  const { state, session, projection, actions } = useStore();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const autoNextTimerRef = useRef<number | null>(null);
  const justAnsweredRef = useRef<string | null>(null);

  function clearAutoNext() {
    if (autoNextTimerRef.current !== null) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
  }

  function cancelAutoNext() {
    clearAutoNext();
    justAnsweredRef.current = null;
  }

  const activeQuestion =
    session && session.kind === "practice" ? getQuestion(session.questionIds[session.currentIndex]) : undefined;
  const study = Boolean(session?.studyMode);
  const completed = session?.status === "completed";
  const isCurrentRevealed = Boolean(
    activeQuestion && session?.kind === "practice" && session.revealed[activeQuestion.questionId],
  );

  useEffect(() => {
    setShowSummary(false);
  }, [session?.id]);

  // 切题后自动回到顶部。
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [session?.id, session?.currentIndex, showSummary]);

  // 切换题目/会话时清理未完成的自动跳题标记。
  useEffect(() => {
    const key = session && activeQuestion ? `${session.id}:${activeQuestion.questionId}` : null;
    if (justAnsweredRef.current !== key) {
      cancelAutoNext();
    }
    return clearAutoNext;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, activeQuestion?.questionId]);

  // 仅当用户在当前题刚刚触发作答且答对时，延迟 600ms 自动跳下一题；回看历史已答对题绝不弹走。
  useEffect(() => {
    if (!session || session.kind !== "practice" || session.status !== "active") {
      clearAutoNext();
      return;
    }
    if (study || completed || !state.settings.autoNextOnCorrect || !activeQuestion || activeQuestion.type === "multiple") {
      clearAutoNext();
      return;
    }
    const key = `${session.id}:${activeQuestion.questionId}`;
    if (!isCurrentRevealed || justAnsweredRef.current !== key) return;
    if (!isCorrect(activeQuestion, session.answers[activeQuestion.questionId] ?? [])) {
      justAnsweredRef.current = null;
      return;
    }
    if (session.currentIndex >= session.questionIds.length - 1) {
      justAnsweredRef.current = null;
      return;
    }
    const targetIndex = session.currentIndex + 1;
    clearAutoNext();
    autoNextTimerRef.current = window.setTimeout(() => {
      autoNextTimerRef.current = null;
      justAnsweredRef.current = null;
      actions.moveQuestion(targetIndex);
    }, 600);
    return clearAutoNext;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    session?.id,
    session?.currentIndex,
    activeQuestion?.questionId,
    isCurrentRevealed,
    study,
    completed,
    state.settings.autoNextOnCorrect,
  ]);

  const validSession =
    session && session.kind === "practice" && (session.status === "active" || session.status === "completed")
      ? session
      : null;

  const shortcutHandlers = useMemo<ShortcutHandlers>(() => {
    if (!validSession || !activeQuestion || showSummary) return {};
    const selected = validSession.answers[activeQuestion.questionId] ?? [];
    const revealed = study || Boolean(validSession.revealed[activeQuestion.questionId]);
    const locked = completed || revealed;
    const isLast = validSession.currentIndex >= validSession.questionIds.length - 1;

    const pickOption = (optionId: string) => {
      if (study || locked) return;
      if (activeQuestion.type === "multiple") {
        const nextSelected = selected.includes(optionId)
          ? selected.filter((id) => id !== optionId)
          : [...selected, optionId];
        actions.setSessionAnswer(activeQuestion.questionId, nextSelected);
      } else {
        if (state.settings.autoNextOnCorrect && isCorrect(activeQuestion, [optionId])) {
          justAnsweredRef.current = `${validSession.id}:${activeQuestion.questionId}`;
        } else {
          justAnsweredRef.current = null;
        }
        actions.answerPractice(activeQuestion.questionId, [optionId]);
      }
    };

    const handlers: ShortcutHandlers = {
      escape: () => {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (sheetOpen) setSheetOpen(false);
      },
      "?": () => {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else {
          blurActiveElement();
          setShortcutsOpen(true);
        }
      },
    };

    if (shortcutsOpen) return handlers;

    handlers.g = () => {
      if (sheetOpen) {
        setSheetOpen(false);
      } else {
        cancelAutoNext();
        blurActiveElement();
        setSheetOpen(true);
      }
    };

    if (sheetOpen) return handlers;

    handlers.s = () => actions.toggleFavorite(activeQuestion.questionId);
    handlers.arrowleft = () => {
      if (validSession.currentIndex > 0) {
        cancelAutoNext();
        actions.moveQuestion(validSession.currentIndex - 1);
      }
    };
    handlers.arrowright = () => {
      cancelAutoNext();
      if (isLast) {
        setShowSummary(true);
      } else {
        actions.moveQuestion(validSession.currentIndex + 1);
      }
    };
    handlers.enter = () => {
      if (activeQuestion.type === "multiple" && !study && !locked && selected.length > 0) {
        actions.answerPractice(activeQuestion.questionId, selected);
      }
    };

    if (activeQuestion.type === "judgment") {
      const pickJudgment = (wantTrue: boolean) => {
        const option = findJudgmentOption(activeQuestion, wantTrue);
        if (option) pickOption(option.id);
      };
      handlers.t = () => pickJudgment(true);
      handlers.y = () => pickJudgment(true);
      handlers["1"] = () => pickJudgment(true);
      handlers.n = () => pickJudgment(false);
      handlers["2"] = () => pickJudgment(false);
    } else {
      const letters = ["a", "b", "c", "d", "e", "f"];
      const digits = ["1", "2", "3", "4", "5", "6"];
      activeQuestion.options.slice(0, 6).forEach((option, index) => {
        handlers[letters[index]] = () => pickOption(option.id);
        handlers[digits[index]] = () => pickOption(option.id);
      });
    }

    return handlers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validSession, activeQuestion, showSummary, study, completed, shortcutsOpen, sheetOpen, state.settings.autoNextOnCorrect]);

  useKeyboardShortcuts(shortcutHandlers, Boolean(validSession && activeQuestion && !showSummary));

  if (!validSession) {
    return (
      <div className="animate-rise">
        <Panel>
          <EmptyState
            icon={RiPlayCircleLine}
            title="没有进行中的练习"
            description="选择一种练习方式开始，或继续已有的模拟考试。"
            actionLabel="去开始练习"
            onAction={() => navigate("/practice")}
          />
        </Panel>
      </div>
    );
  }

  const sessionCorrectIds = validSession.questionIds.filter((id) => {
    const item = getQuestion(id);
    return item && validSession.revealed[id] && isCorrect(item, validSession.answers[id] ?? []);
  });
  const sessionAnsweredIds = validSession.questionIds.filter((id) => Boolean(validSession.revealed[id]));
  const sessionWrongIds = sessionAnsweredIds.filter((id) => !sessionCorrectIds.includes(id));
  const sessionCorrect = sessionCorrectIds.length;
  const sessionAnswered = sessionAnsweredIds.length;
  const sessionWrong = sessionWrongIds.length;
  const sessionAccuracy = sessionAnswered > 0 ? percent(sessionCorrect, sessionAnswered) : null;

  function finishAndLeave() {
    cancelAutoNext();
    const mode = validSession?.mode;
    actions.finishPractice();
    toast.success("本轮练习已结束", {
      description:
        mode === "unanswered"
          ? "作答记录已保留；再次进入只会刷还没做的题。"
          : "作答记录与错题/收藏已保留；下次顺序练习从断点继续。",
    });
    navigate("/practice");
  }

  function retryRoundWrong() {
    if (!validSession || sessionWrongIds.length === 0) return;
    cancelAutoNext();
    const created = actions.startSession({
      kind: "practice",
      mode: "mistakes",
      bankId: validSession.bankId,
      questionIds: sessionWrongIds,
      count: sessionWrongIds.length,
      studyMode: false,
      title: "重练本轮错题",
    });
    if (!created) {
      toast.error("无法开始重练");
      return;
    }
    setShowSummary(false);
  }

  function restartRound() {
    if (!validSession) return;
    cancelAutoNext();
    const nextMode = validSession.mode === "mock" ? "random" : validSession.mode;
    const created = actions.startSession({
      kind: "practice",
      mode: nextMode,
      bankId: validSession.bankId,
      chapterId: validSession.chapterId,
      count: validSession.questionIds.length,
      resume: nextMode === "chapter",
      studyMode: validSession.studyMode,
      title: validSession.title,
    });
    if (!created) {
      toast.info("当前范围没有更多可刷题目");
      actions.finishPractice();
      navigate("/practice");
      return;
    }
    setShowSummary(false);
  }

  if (showSummary) {
    return (
      <div className="animate-rise mx-auto flex max-w-2xl flex-col gap-5 py-4">
        <Panel className="flex flex-col items-center p-6 text-center sm:p-10">
          <span className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent-50 text-accent-600">
            <RiTrophyLine className="size-7" aria-hidden />
          </span>
          <h1 className="text-display-4-semibold text-text-primary">{study ? "本轮背题结束" : "本轮练习结算"}</h1>
          <p className="mt-1.5 text-body-2-regular text-text-secondary">
            {validSession.title} · 共 {validSession.questionIds.length} 题
          </p>

          {study ? (
            <p className="mt-6 rounded-2xl border border-accent-200 bg-accent-50/60 px-4 py-3 text-body-2-regular text-text-secondary">
              本轮为背题模式，作答记录不计入统计；收藏的题目已自动保存。
            </p>
          ) : (
            <div className="mt-6 grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-border-button-default bg-background-secondary-default/60 p-4">
                <p className="text-caption-1-medium text-text-tertiary">本轮已答</p>
                <p className="mt-1 text-title-2-semibold text-text-primary tabular">
                  {sessionAnswered}
                  <span className="text-caption-1-medium text-text-tertiary">/{validSession.questionIds.length}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-status-lime-text/20 bg-status-lime-background/60 p-4">
                <p className="text-caption-1-medium text-status-lime-text">答对</p>
                <p className="mt-1 text-title-2-semibold text-status-lime-text tabular">{sessionCorrect}</p>
              </div>
              <div className="rounded-2xl border border-status-rose-text/20 bg-status-rose-background/60 p-4">
                <p className="text-caption-1-medium text-status-rose-text">答错</p>
                <p className="mt-1 text-title-2-semibold text-status-rose-text tabular">{sessionWrong}</p>
              </div>
              <div className="rounded-2xl border border-border-button-default bg-background-secondary-default/60 p-4">
                <p className="text-caption-1-medium text-text-tertiary">正确率</p>
                <p className="mt-1 text-title-2-semibold text-text-primary tabular">
                  {sessionAccuracy === null ? "—" : `${sessionAccuracy}%`}
                </p>
              </div>
            </div>
          )}

          <div className="mt-7 flex w-full flex-col gap-2.5 sm:flex-row sm:justify-center">
            {!study && sessionWrongIds.length > 0 ? (
              <Button leadingIcon={RiErrorWarningLine} onClick={retryRoundWrong}>
                重练本轮错题（{sessionWrongIds.length}）
              </Button>
            ) : null}
            <Button
              variant={!study && sessionWrongIds.length > 0 ? "secondary" : "primary"}
              leadingIcon={RiRefreshLine}
              onClick={restartRound}
            >
              再刷一轮
            </Button>
            <Button variant="secondary" onClick={finishAndLeave}>
              返回概览
            </Button>
          </div>
          <Button size="xs" variant="ghost" className="mt-3" onClick={() => setShowSummary(false)}>
            返回继续查看题目
          </Button>
        </Panel>

        <div className="flex flex-col items-center gap-2 text-center">
          <p className="text-caption-1-medium text-text-tertiary">祝这科稳过 🎓 · 26级 FULIE 制作</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="xs" variant="secondary" leadingIcon={RiFileCopyLine} onClick={() => void copyShareText()}>
              复制分享给室友
            </Button>
            <Button size="xs" variant="ghost" onClick={openAboutModal}>
              关于作者
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const question = activeQuestion;
  if (!question) {
    return (
      <Panel>
        <EmptyState icon={RiErrorWarningLine} title="题目不存在" description="题库数据可能已更新，请重新开始一轮练习。" actionLabel="返回" onAction={() => navigate("/practice")} />
      </Panel>
    );
  }

  const selected = validSession.answers[question.questionId] ?? [];
  const revealed = study || Boolean(validSession.revealed[question.questionId]);
  const locked = completed || revealed;
  const graded = !study && Boolean(validSession.revealed[question.questionId]);
  const correct = graded && isCorrect(question, selected);
  const bank = getBank(validSession.bankId);
  const isCode = isCodeQuestion(question, bankPreservesLineBreaks(bank));
  const chapter = bank.chapters.find((item) => item.chapterId === question.chapterId);
  const linkedCards = cardsForBank(bank.bankId).filter((card) => card.questionIds.includes(question.questionId));
  const sessionDraft = validSession.questionIds.filter(
    (id) => !validSession.revealed[id] && (validSession.answers[id]?.length ?? 0) > 0,
  ).length;
  const isLast = validSession.currentIndex >= validSession.questionIds.length - 1;
  const isPendingMultiple = question.type === "multiple" && !study && !locked;

  function selectOption(optionId: string) {
    if (study || locked || !question || !validSession) return;
    if (question.type === "multiple") {
      const nextSelected = selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId];
      actions.setSessionAnswer(question.questionId, nextSelected);
    } else {
      if (state.settings.autoNextOnCorrect && isCorrect(question, [optionId])) {
        justAnsweredRef.current = `${validSession.id}:${question.questionId}`;
      } else {
        justAnsweredRef.current = null;
      }
      actions.answerPractice(question.questionId, [optionId]);
    }
  }

  function moveTo(index: number) {
    cancelAutoNext();
    actions.moveQuestion(index);
  }

  function next() {
    if (!validSession) return;
    cancelAutoNext();
    if (isLast) {
      setShowSummary(true);
      return;
    }
    actions.moveQuestion(validSession.currentIndex + 1);
  }

  function submitMultipleAnswer() {
    if (!question || question.type !== "multiple" || study || locked || selected.length === 0) return;
    actions.answerPractice(question.questionId, selected);
  }

  function openSheet() {
    cancelAutoNext();
    blurActiveElement();
    setSheetOpen(true);
  }

  function handleToggleStudyMode() {
    cancelAutoNext();
    actions.toggleSessionStudyMode();
    toast.info(study ? "已切回刷题模式" : "已切换为背题模式", {
      description: study ? "后续作答将正常判分并计入统计。" : "直接显示答案与解析，不影响已有作答记录。",
    });
  }

  const sheet = (
    <div>
      {!study ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-body-2-semibold">
          <span className="flex items-center gap-1.5 text-status-lime-text">
            <RiCheckboxCircleLine className="size-4" aria-hidden />
            答对 {sessionCorrect}
          </span>
          <span className="flex items-center gap-1.5 text-status-rose-text">
            <RiCloseCircleLine className="size-4" aria-hidden />
            答错 {sessionWrong}
          </span>
          <span className="text-caption-1-medium text-text-tertiary">
            已答 {sessionAnswered}/{validSession.questionIds.length}
            {sessionDraft > 0 ? ` · 待提交 ${sessionDraft}` : ""}
          </span>
        </div>
      ) : null}
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10 xl:grid-cols-6">
        {validSession.questionIds.map((id, index) => {
          const answered = Boolean(validSession.revealed[id]);
          const hasDraft = !answered && (validSession.answers[id]?.length ?? 0) > 0;
          const item = getQuestion(id);
          const wasCorrect = answered && item && isCorrect(item, validSession.answers[id] ?? []);
          const flagged = validSession.flagged.includes(id);
          const hist = projection.statsByQuestion.get(id);
          const histCorrect = !answered && !hasDraft && Boolean(hist && hist.attempts > 0 && hist.lastCorrect === true);
          const histWrong = !answered && !hasDraft && Boolean(hist && hist.attempts > 0 && hist.lastCorrect === false);
          const statusLabel = answered
            ? wasCorrect
              ? "本轮答对"
              : "本轮答错"
            : hasDraft
              ? "待提交"
              : histCorrect
                ? "历史答对"
                : histWrong
                  ? "历史错题"
                  : "未作答";
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                moveTo(index);
                setSheetOpen(false);
              }}
              className={cx(
                "relative flex aspect-square cursor-pointer items-center justify-center rounded-lg text-caption-2-semibold tabular",
                index === validSession.currentIndex
                  ? "bg-accent-600 text-white"
                  : answered
                    ? wasCorrect
                      ? "bg-status-lime-background text-status-lime-text"
                      : "bg-status-rose-background text-status-rose-text"
                    : hasDraft
                      ? "border border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-300"
                      : histCorrect
                        ? "border border-status-lime-text/30 bg-status-lime-background/40 text-status-lime-text/80"
                        : histWrong
                          ? "border border-status-rose-text/30 bg-status-rose-background/40 text-status-rose-text/80"
                          : "bg-background-secondary-default text-text-secondary hover:bg-background-tertiary-default",
              )}
              aria-label={`第 ${index + 1} 题，${statusLabel}${flagged ? "，已标记" : ""}`}
            >
              {index + 1}
              {flagged ? <span className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-orange-500" /> : null}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-caption-2-medium text-text-tertiary">
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-status-lime-background ring-1 ring-status-lime-text/40" />
          本轮对
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-status-rose-background ring-1 ring-status-rose-text/40" />
          本轮错
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-sm border border-status-lime-text/35 bg-status-lime-background/40" />
          历史对
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-sm border border-status-rose-text/35 bg-status-rose-background/40" />
          历史错
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-sm bg-background-secondary-default ring-1 ring-border-button-default" />
          未做
        </span>
      </div>
      {!study && sessionDraft > 0 ? (
        <p className="mt-3 text-caption-1-medium text-amber-700 dark:text-amber-300">琥珀色题号为已勾选但未提交的多选题。</p>
      ) : null}
      {!study && state.settings.autoNextOnCorrect ? (
        <p className="mt-3 text-caption-1-medium text-text-tertiary">单选/判断答对后自动跳下一题，可在“设置与数据”关闭。</p>
      ) : null}
    </div>
  );

  return (
    // 不加 animate-rise：动画的 transform 会把 fixed 底栏变成随页面滚动的定位。
    <div className="flex flex-col gap-4 pb-24">
      <div className="sticky top-2 z-20 -mx-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-primary-default px-3 py-2 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            iconOnly
            size="small"
            variant="ghost"
            leadingIcon={RiArrowLeftLine}
            aria-label="退出练习"
            onClick={() => {
              cancelAutoNext();
              navigate("/practice");
            }}
          />
          <span className="truncate text-body-2-semibold text-text-primary">{validSession.title}</span>
          <span className="shrink-0 text-caption-1-medium text-text-tertiary tabular">
            {validSession.currentIndex + 1}/{validSession.questionIds.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {!completed ? (
            <Button
              size="small"
              variant="secondary"
              leadingIcon={study ? RiEditLine : RiEyeLine}
              onClick={handleToggleStudyMode}
              className={cx(
                "px-2.5",
                study && "border-accent-300 bg-accent-50 text-accent-700 hover:bg-accent-100/70",
              )}
            >
              <span className="hidden sm:inline">{study ? "切回刷题" : "背题模式"}</span>
              <span className="sm:hidden">{study ? "刷题" : "背题"}</span>
            </Button>
          ) : null}
          <Button
            iconOnly
            size="small"
            variant="secondary"
            leadingIcon={RiKeyboardLine}
            aria-label="键盘快捷键说明"
            onClick={() => {
              blurActiveElement();
              setShortcutsOpen(true);
            }}
            className="hidden sm:inline-flex"
          />
          <Button
            iconOnly
            size="small"
            variant="secondary"
            leadingIcon={validSession.flagged.includes(question.questionId) ? RiFlagFill : RiFlagLine}
            aria-label={validSession.flagged.includes(question.questionId) ? "取消标记" : "标记本题"}
            onClick={() => actions.toggleFlag(question.questionId)}
          />
          <Button
            iconOnly
            size="small"
            variant="secondary"
            leadingIcon={projection.statsByQuestion.get(question.questionId)?.favorite ? RiStarFill : RiStarLine}
            aria-label={projection.statsByQuestion.get(question.questionId)?.favorite ? "取消收藏" : "收藏本题"}
            onClick={() => actions.toggleFavorite(question.questionId)}
          />
        </div>
        <div className="basis-full">
          <div className="h-1 overflow-hidden rounded-full bg-background-tertiary-default">
            <div
              className="h-full rounded-full bg-accent-600 transition-[width] duration-300"
              style={{ width: `${((validSession.currentIndex + 1) / validSession.questionIds.length) * 100}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex flex-col gap-4">
          {completed ? (
            <Panel className="flex flex-wrap items-center justify-between gap-3 border-status-lime-text/30 bg-status-lime-background p-4">
              <div>
                <p className="text-body-2-semibold text-status-lime-text">本轮练习已全部完成</p>
                <p className="mt-0.5 text-caption-1-medium text-text-secondary tabular">
                  已作答 {Object.keys(validSession.revealed).length}/{validSession.questionIds.length} 题，答对 {sessionCorrect} 题。
                </p>
              </div>
              <Button size="small" onClick={() => setShowSummary(true)}>
                查看结算摘要
              </Button>
            </Panel>
          ) : null}
          <Panel className="p-5 sm:p-7">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Chip color="neutral" variant="caption">
                {question.type === "judgment" ? "判断题" : question.type === "multiple" ? "多选题" : "单选题"}
              </Chip>
              {chapter ? <span className="text-caption-1-medium text-text-tertiary">{chapter.title}</span> : null}
              {question.score ? <span className="text-caption-1-medium text-text-tertiary">· {question.score}</span> : null}
            </div>

            {isCode ? (
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border-button-default bg-background-secondary-default p-4 font-mono text-[13px] leading-relaxed text-text-primary">
                {question.stem}
              </pre>
            ) : (
              <h1 className="whitespace-pre-wrap text-title-2-semibold leading-relaxed text-text-primary sm:text-title-1-semibold">
                {question.stem}
              </h1>
            )}

            {question.type === "multiple" ? (
              <div className="mt-6 flex flex-col gap-2.5">
                {question.options.map((option) => {
                  const isSelected = selected.includes(option.id);
                  const isAnswer = question.answerKey.includes(option.id);
                  return (
                    <Checkbox
                      key={option.id}
                      className={cx(
                        "option-card w-full rounded-2xl border p-4 transition-colors",
                        optionTone(revealed, isSelected, isAnswer),
                      )}
                      isSelected={isSelected}
                      isDisabled={locked}
                      onChange={() => selectOption(option.id)}
                    >
                      <span className="flex w-full items-start gap-3">
                        <OptionBadge label={option.label} selected={isSelected} revealed={revealed} correct={isAnswer} />
                        <span className="whitespace-pre-wrap pt-0.5 text-body-regular text-text-primary">{option.text}</span>
                      </span>
                    </Checkbox>
                  );
                })}
                {isPendingMultiple ? (
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <Button isDisabled={selected.length === 0} onClick={submitMultipleAnswer}>
                      提交答案
                    </Button>
                    <span className="text-caption-1-medium text-text-tertiary">
                      {selected.length > 0 ? `已选 ${selected.length} 项 · 按 Enter 可直接提交` : "请至少勾选 1 个选项"}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                onKeyDownCapture={(event) => {
                  if (
                    event.key === "ArrowUp" ||
                    event.key === "ArrowDown" ||
                    event.key === "ArrowLeft" ||
                    event.key === "ArrowRight"
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (event.key === "ArrowLeft" && validSession.currentIndex > 0) {
                      moveTo(validSession.currentIndex - 1);
                    } else if (event.key === "ArrowRight") {
                      next();
                    }
                  }
                }}
              >
                <RadioGroup
                  aria-label="选择答案"
                  value={selected[0] ?? ""}
                  onChange={(value) => selectOption(value)}
                  className="mt-6 flex flex-col gap-2.5"
                >
                  {question.options.map((option) => {
                    const isSelected = selected.includes(option.id);
                    const isAnswer = question.answerKey.includes(option.id);
                    return (
                      <div
                        key={option.id}
                        className={cx(
                          "option-card rounded-2xl border p-4 transition-colors",
                          optionTone(revealed, isSelected, isAnswer),
                        )}
                        onClick={() => selectOption(option.id)}
                      >
                        <Radio value={option.id} isDisabled={locked} className="w-full">
                          <span className="flex w-full items-start gap-3">
                            <OptionBadge label={option.label} selected={isSelected} revealed={revealed} correct={isAnswer} />
                            <span className="whitespace-pre-wrap pt-0.5 text-body-regular text-text-primary">{option.text}</span>
                          </span>
                        </Radio>
                      </div>
                    );
                  })}
                </RadioGroup>
              </div>
            )}

            {revealed ? (
              <div
                className={cx(
                  "mt-6 rounded-2xl border p-4",
                  study
                    ? "border-accent-200 bg-accent-50/60"
                    : correct
                      ? "border-status-lime-text/30 bg-status-lime-background"
                      : "border-status-rose-text/30 bg-status-rose-background",
                )}
              >
                {study ? (
                  <p className="flex items-center gap-2 text-body-semibold text-accent-700">
                    <RiEyeLine className="size-5" aria-hidden />
                    背题模式 · 不计入统计
                  </p>
                ) : (
                  <p className={cx("flex items-center gap-2 text-body-semibold", correct ? "text-status-lime-text" : "text-status-rose-text")}>
                    {correct ? <RiCheckboxCircleLine className="size-5" /> : <RiCloseCircleLine className="size-5" />}
                    {correct ? "回答正确" : "回答错误"}
                  </p>
                )}
                <p className="mt-2 text-body-2-regular text-text-primary">
                  官方答案：<strong>{formatOfficialAnswer(question)}</strong>
                </p>
                <ExplanationBlock question={question} />
                {state.settings.showSourceInPractice ? (
                  <p className="mt-2 text-caption-1-medium text-text-secondary">来源：{question.sourceTitle}</p>
                ) : null}
                <div className="mt-3 border-t border-separator-border/60 pt-2">
                  <button
                    type="button"
                    onClick={openAboutModal}
                    className="cursor-pointer text-caption-2-medium text-text-tertiary transition-colors hover:text-text-secondary"
                  >
                    题目有误或想加新题库？反馈给我
                  </button>
                </div>
              </div>
            ) : null}
          </Panel>

          {linkedCards.length > 0 ? (
            <Panel className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-body-2-semibold text-text-primary">
                  <RiLightbulbFlashLine className="size-4 text-accent-600" aria-hidden />
                  关联知识卡
                </p>
                <Button size="xs" variant="ghost" onClick={() => navigate("/cards")}>
                  去复习
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {linkedCards.map((card) => (
                  <button
                    key={card.cardId}
                    type="button"
                    onClick={() => navigate(`/cards?card=${encodeURIComponent(card.cardId)}`)}
                    className="cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <Chip color="purple" variant="caption" className="transition-opacity hover:opacity-80">
                      {card.title}
                    </Chip>
                  </button>
                ))}
              </div>
            </Panel>
          ) : null}
        </div>

        <Panel className="hidden p-4 xl:sticky xl:top-20 xl:block xl:max-h-[calc(100vh-160px)] xl:self-start xl:overflow-y-auto">
          <p className="mb-3 text-caption-1-semibold uppercase tracking-[0.1em] text-text-tertiary">题卡</p>
          {sheet}
        </Panel>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-separator-border bg-background-primary-default pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex h-[60px] max-w-[1280px] flex-nowrap items-center gap-1.5 px-3 sm:gap-2 sm:px-6 lg:px-10">
          {!study ? (
            <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-caption-1-semibold tabular sm:me-1 sm:gap-3 sm:text-body-2-semibold">
              <span className="flex items-center gap-0.5 text-status-lime-text sm:gap-1">
                <RiCheckboxCircleLine className="size-4 shrink-0" aria-hidden />
                {sessionCorrect}
              </span>
              <span className="flex items-center gap-0.5 text-status-rose-text sm:gap-1">
                <RiCloseCircleLine className="size-4 shrink-0" aria-hidden />
                {sessionWrong}
              </span>
            </div>
          ) : null}
          <Button
            size="medium"
            variant="secondary"
            leadingIcon={RiLayoutGridLine}
            aria-label={`打开题卡，当前第 ${validSession.currentIndex + 1} 题，共 ${validSession.questionIds.length} 题`}
            onClick={openSheet}
            className="min-h-10 min-w-10 shrink-0 gap-0 whitespace-nowrap px-0 sm:gap-1.5 sm:px-3 xl:hidden"
          >
            <span className="hidden tabular sm:inline">
              题卡 {validSession.currentIndex + 1}/{validSession.questionIds.length}
            </span>
          </Button>
          <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              size="medium"
              variant="secondary"
              leadingIcon={RiArrowLeftLine}
              aria-label="上一题"
              isDisabled={validSession.currentIndex === 0}
              onClick={() => moveTo(validSession.currentIndex - 1)}
              className="min-h-10 min-w-10 shrink-0 gap-0 whitespace-nowrap px-0 sm:gap-1.5 sm:px-3"
            >
              <span className="hidden sm:inline">上一题</span>
            </Button>
            {isPendingMultiple ? (
              <Button
                size="medium"
                isDisabled={selected.length === 0}
                onClick={submitMultipleAnswer}
                className="min-h-10 shrink-0 whitespace-nowrap px-3"
              >
                <span className="sm:hidden">提交</span>
                <span className="hidden sm:inline">提交答案</span>
              </Button>
            ) : null}
            <Button
              size="medium"
              variant={isPendingMultiple ? "secondary" : "primary"}
              trailingIcon={RiArrowRightLine}
              onClick={next}
              className="min-h-10 shrink-0 whitespace-nowrap px-2.5 sm:px-3"
            >
              <span className="sm:hidden">{isLast ? "完成" : "下一题"}</span>
              <span className="hidden sm:inline">{isLast ? "完成练习" : "下一题"}</span>
            </Button>
          </div>
        </div>
      </div>

      <Drawer isOpen={sheetOpen} onOpenChange={setSheetOpen} placement="bottom" aria-label="题卡">
        <DrawerHeader title="题卡" description={`${validSession.title} · 点击题号跳转`} />
        <DrawerBody className="p-4">{sheet}</DrawerBody>
      </Drawer>

      <ShortcutsHelpModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

function formatSelectedAnswer(question: BankQuestion, selected: readonly string[]): string | null {
  if (selected.length === 0) return null;
  const chosen = new Set(selected);
  const parts = question.options
    .filter((option) => chosen.has(option.id))
    .map((option) => `${option.label}. ${option.text}`);
  const unknown = selected.filter((id) => !question.options.some((option) => option.id === id)).length;
  if (unknown > 0) parts.push("选项已更新");
  return parts.length > 0 ? parts.join(" / ") : null;
}

function optionTone(revealed: boolean, selected: boolean, answer: boolean): string {
  if (revealed && answer) return "border-status-lime-text bg-status-lime-background";
  if (revealed && selected && !answer) return "border-status-rose-text bg-status-rose-background";
  if (selected) return "border-accent-400 bg-accent-50";
  return "border-border-button-default bg-background-primary-default hover:border-border-button-hover hover:bg-background-primary-hover";
}

function OptionBadge({
  label,
  selected,
  revealed,
  correct,
}: {
  label: string;
  selected: boolean;
  revealed: boolean;
  correct: boolean;
}) {
  return (
    <span
      className={cx(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-caption-1-semibold",
        revealed && correct
          ? "bg-status-lime-text text-white"
          : revealed && selected
            ? "bg-status-rose-text text-white"
            : selected
              ? "bg-accent-600 text-white"
              : "bg-background-secondary-default text-text-secondary",
      )}
    >
      {label}
    </span>
  );
}

export function QuestionListPage({ kind }: { kind: "mistakes" | "favorites" }) {
  const { projection, session, actions, activeBank } = useStore();
  const [chapterId, setChapterId] = useState("");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(QUESTION_LIST_PAGE_SIZE);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const preserveLineBreaks = bankPreservesLineBreaks(activeBank);

  useEffect(() => {
    setChapterId("");
    setSearch("");
    setVisibleCount(QUESTION_LIST_PAGE_SIZE);
  }, [activeBank.bankId, kind]);

  useEffect(() => {
    setVisibleCount(QUESTION_LIST_PAGE_SIZE);
  }, [chapterId, search]);

  const bankQuestionIds = useMemo(
    () => new Set(activeBank.questions.map((question) => question.questionId)),
    [activeBank.questions],
  );
  const ids = (kind === "mistakes" ? projection.wrongQuestionIds : projection.favoriteQuestionIds).filter((id) =>
    bankQuestionIds.has(id),
  );
  const chapterFiltered = ids
    .map((id) => getQuestion(id))
    .filter((question): question is NonNullable<typeof question> => Boolean(question))
    .filter((question) => !chapterId || question.chapterId === chapterId);
  const normalizedSearch = search.trim().toLowerCase();
  const questions = chapterFiltered.filter(
    (question) =>
      !normalizedSearch ||
      question.stem.toLowerCase().includes(normalizedSearch) ||
      question.sourceTitle.toLowerCase().includes(normalizedSearch),
  );
  const hasFilter = Boolean(chapterId || normalizedSearch);
  const selectedChapter = chapterId ? activeBank.chapters.find((chapter) => chapter.chapterId === chapterId) : undefined;
  const visibleQuestions = questions.slice(0, visibleCount);
  const remainingToShow = Math.max(0, questions.length - visibleQuestions.length);

  function startDrill() {
    if (questions.length === 0) {
      toast.error("没有可练习的题目");
      return;
    }
    const baseTitle = kind === "mistakes" ? "错题重练" : "收藏练习";
    const title = selectedChapter
      ? `${baseTitle} · ${selectedChapter.title}`
      : normalizedSearch
        ? `${baseTitle} · 筛选结果`
        : baseTitle;

    const run = () => {
      const created = actions.startSession({
        kind: "practice",
        mode: kind,
        bankId: activeBank.bankId,
        chapterId: chapterId || undefined,
        questionIds: normalizedSearch ? questions.map((q) => q.questionId) : undefined,
        count: questions.length,
        studyMode: false,
        title,
      });
      if (!created) {
        toast.error("没有可练习的题目");
        return;
      }
      navigate("/session");
    };

    const ongoing = getActiveBankSession(session, activeBank.bankId);
    if (ongoing && hasSessionProgress(ongoing)) {
      const isMock = ongoing.kind === "mock" || ongoing.mode === "mock";
      const answered = countSessionAnswered(ongoing);
      setPendingConfirm({
        title: isMock ? "覆盖进行中的模拟考试？" : "覆盖当前练习进度？",
        description: isMock
          ? `你正在进行「${ongoing.title}」（已作答 ${answered}/${ongoing.questionIds.length} 题），开启「${title}」会直接放弃本场考试。`
          : `当前有未完成的「${ongoing.title}」（已作答 ${answered}/${ongoing.questionIds.length} 题），开启「${title}」将替换当前会话。`,
        body: isMock ? "放弃后本场模考不会生成成绩单。" : "你已提交的做题记录与错题/收藏仍会保留。",
        confirmLabel: isMock ? "放弃模考并开始" : "确认覆盖并开始",
        confirmVariant: isMock ? "danger" : "primary",
        onConfirm: run,
      });
      return;
    }
    run();
  }

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow={kind === "mistakes" ? "Mistakes" : "Favorites"}
        title={kind === "mistakes" ? "错题本" : "收藏夹"}
        description={
          kind === "mistakes"
            ? "只收录最近一次答错的题目；重新答对后会自动移出错题本，历史做题记录仍会保留。"
            : "在练习或复盘时收藏的题目会汇总在这里；取消收藏后会立即从列表移除，并同步到云端。"
        }
        actions={
          <Button leadingIcon={RiPlayCircleLine} onClick={startDrill} isDisabled={questions.length === 0}>
            开始{kind === "mistakes" ? "错题重练" : "收藏练习"}
          </Button>
        }
      />

      <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <Select label="章节" className="sm:w-80" selectedKey={chapterId || "all"} onSelectionChange={(key) => setChapterId(String(key) === "all" ? "" : String(key))}>
          <SelectItem id="all">全部章节</SelectItem>
          {activeBank.chapters.map((chapter) => (
            <SelectItem id={chapter.chapterId} key={chapter.chapterId}>
              {chapter.title}
            </SelectItem>
          ))}
        </Select>
        <Input label="搜索题干或来源" value={search} onChange={(value) => setSearch(value)} className="sm:w-72" placeholder="输入关键词" />
        <Button size="small" variant="secondary" leadingIcon={RiShuffleLine} onClick={startDrill} isDisabled={questions.length === 0} className="sm:ms-auto">
          抽题练习
        </Button>
      </Panel>

      {questions.length === 0 ? (
        <Panel>
          {ids.length > 0 && hasFilter ? (
            <EmptyState
              icon={kind === "mistakes" ? RiErrorWarningLine : RiStarLine}
              title="当前筛选下没有匹配的题目"
              description="试试切换其他章节或清空搜索关键词。"
              actionLabel="清空筛选"
              onAction={() => {
                setChapterId("");
                setSearch("");
              }}
            />
          ) : (
            <EmptyState
              icon={kind === "mistakes" ? RiErrorWarningLine : RiStarLine}
              title={kind === "mistakes" ? "错题本是空的" : "还没有收藏"}
              description={
                kind === "mistakes"
                  ? "完成练习后，最近一次答错的题会自动进入这里。"
                  : "在练习或复盘时点击星标，就能把题目收进这里。"
              }
              actionLabel="去练习"
              onAction={() => navigate("/practice")}
            />
          )}
        </Panel>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-caption-1-medium text-text-tertiary">
            已显示 {visibleQuestions.length} / {questions.length} 题
            {hasFilter && questions.length !== ids.length ? `（共 ${ids.length} 题）` : ""}
          </p>
          {visibleQuestions.map((question) => {
            const stat = projection.statsByQuestion.get(question.questionId);
            return (
              <Panel key={question.questionId} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Chip color={kind === "mistakes" ? "rose" : "orange"} variant="caption">
                        {question.type === "judgment" ? "判断题" : question.type === "multiple" ? "多选题" : "单选题"}
                      </Chip>
                      <span className="truncate text-caption-1-medium text-text-tertiary">{question.sourceTitle}</span>
                    </div>
                    {isCodeQuestion(question, preserveLineBreaks) ? (
                      <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border-button-default bg-background-secondary-default p-3 font-mono text-[13px] leading-relaxed text-text-primary">
                        {question.stem}
                      </pre>
                    ) : (
                      <p className="whitespace-pre-wrap text-body-medium text-text-primary">{question.stem}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption-1-medium text-text-secondary">
                      <span>官方答案：{formatOfficialAnswer(question)}</span>
                      <span>
                        上次作答：
                        {formatSelectedAnswer(question, stat?.lastSelected ?? []) ?? "暂无作答记录"}
                      </span>
                    </div>
                    <ExplanationBlock question={question} compact />
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      iconOnly
                      size="small"
                      variant="secondary"
                      leadingIcon={stat?.favorite ? RiStarFill : RiStarLine}
                      aria-label={stat?.favorite ? "取消收藏" : "收藏"}
                      onClick={() => actions.toggleFavorite(question.questionId)}
                    />
                    <Button size="xs" variant="ghost" onClick={() => navigate(`/practice?mode=${kind}&chapter=${question.chapterId}`)}>
                      练同类
                    </Button>
                  </div>
                </div>
              </Panel>
            );
          })}
          {remainingToShow > 0 ? (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                onClick={() => setVisibleCount((prev) => prev + QUESTION_LIST_PAGE_SIZE)}
              >
                加载更多（剩余 {remainingToShow} 题）
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <SessionConfirmModal pending={pendingConfirm} onClose={() => setPendingConfirm(null)} />
    </div>
  );
}
