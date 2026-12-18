import { useMemo, useState } from "react";
import {
  RiArrowRightLine,
  RiArticleLine,
  RiBookOpenLine,
  RiCheckDoubleLine,
  RiErrorWarningLine,
  RiEyeLine,
  RiPlayCircleLine,
  RiSparklingLine,
  RiTimerLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { Chip } from "@/components/base/badges/chip";
import { useStore } from "@/store/app-store";
import { banks } from "@/lib/bank";
import { navigate } from "@/lib/router";
import { formatDateTime, formatShortDate, percent } from "@/lib/scoring";
import { Panel, ProgressRow, SectionHeading } from "@/ui/common";
import { cx } from "@/utils/cx";

type ChapterSort = "catalog" | "coverage";

export function DashboardPage() {
  const { state, projection, session, actions, activeBank } = useStore();
  const [chapterSort, setChapterSort] = useState<ChapterSort>("catalog");
  const [showAllChapters, setShowAllChapters] = useState(false);

  const total = activeBank.collected;
  const unansweredCount = Math.max(0, total - projection.attempted);
  const wrongCount = projection.wrongQuestionIds.length;
  const coverage = percent(projection.attempted, total);
  const hasCram = activeBank.bankId === "bank_chaoxing_military_theory";

  const activeBankSession =
    session && session.status === "active" && session.bankId === activeBank.bankId ? session : null;
  const hasActiveMock = Boolean(
    activeBankSession && (activeBankSession.kind === "mock" || activeBankSession.mode === "mock"),
  );

  const mockCount = Math.min(state.settings.defaultMockCount, total);
  const mockMinutes = state.settings.defaultMockMinutes;

  const recentExams = projection.examHistory.slice(0, 3);
  const recentExam = recentExams[0] ?? null;

  const allChapterRows = useMemo(() => {
    const rows = activeBank.chapters.map((chapter, index) => {
      const questions = activeBank.questions.filter((question) => question.chapterId === chapter.chapterId);
      let attempted = 0;
      let correct = 0;
      let attempts = 0;
      for (const question of questions) {
        const stat = projection.statsByQuestion.get(question.questionId);
        if (stat && stat.attempts > 0) {
          attempted += 1;
          correct += stat.correct;
          attempts += stat.attempts;
        }
      }
      const ratio = questions.length > 0 ? attempted / questions.length : 0;
      return {
        chapter,
        index,
        attempted,
        attempts,
        total: questions.length,
        accuracy: attempts > 0 ? percent(correct, attempts) : 0,
        ratio,
      };
    });
    if (chapterSort === "coverage") {
      return [...rows].sort((a, b) => a.ratio - b.ratio || a.index - b.index);
    }
    return rows;
  }, [activeBank.chapters, activeBank.questions, chapterSort, projection.statsByQuestion]);

  const visibleChapters = showAllChapters ? allChapterRows : allChapterRows.slice(0, 8);
  const hasMoreChapters = allChapterRows.length > 8;

  function switchBankFromBar(nextBankId: string) {
    if (nextBankId === activeBank.bankId) return;
    if (hasActiveMock) {
      window.dispatchEvent(new CustomEvent("studydeck:open-bank-picker"));
      return;
    }
    actions.selectBank(nextBankId);
    setShowAllChapters(false);
  }

  function startUnanswered() {
    if (hasActiveMock) {
      navigate("/exam");
      return;
    }
    if (unansweredCount === 0) {
      navigate("/practice");
      return;
    }
    const created = actions.startSession({
      kind: "practice",
      mode: "unanswered",
      bankId: activeBank.bankId,
      count: unansweredCount,
      title: "只刷未做",
      studyMode: false,
    });
    navigate(created ? "/session" : "/practice");
  }

  function startStudyMode() {
    if (hasActiveMock) {
      navigate("/exam");
      return;
    }
    const created = actions.startSession({
      kind: "practice",
      mode: "chapter",
      bankId: activeBank.bankId,
      count: total,
      resume: true,
      studyMode: true,
      title: "背题速览",
    });
    navigate(created ? "/session" : "/practice");
  }

  function handlePrimaryCta() {
    if (activeBankSession) {
      navigate(activeBankSession.kind === "mock" ? "/exam" : "/session");
      return;
    }
    startUnanswered();
  }

  const zeroAttempted = projection.attempted === 0;
  const recentExamScore = recentExam ? percent(recentExam.correct, recentExam.totalQuestions) : 0;

  return (
    <div className="animate-rise flex min-w-0 flex-col gap-5 sm:gap-6">
      {/* 直出题库切换条 */}
      <div
        role="tablist"
        aria-label="切换题库"
        className="no-scrollbar -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
      >
        {banks.map((bank) => {
          const active = bank.bankId === activeBank.bankId;
          return (
            <button
              key={bank.bankId}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchBankFromBar(bank.bankId)}
              className={cx(
                "flex shrink-0 snap-start cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-body-2-medium whitespace-nowrap transition-colors",
                active
                  ? "border-accent-600 bg-accent-600 text-white shadow-xs"
                  : "border-border-button-default bg-background-primary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary",
              )}
            >
              <span>{bank.shortTitle}</span>
              <span
                className={cx(
                  "text-caption-2-medium tabular",
                  active ? "text-white/80" : "text-text-tertiary",
                )}
              >
                {bank.collected} 题
              </span>
            </button>
          );
        })}
      </div>

      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card sm:p-7">
        <div className="pointer-events-none absolute -end-24 -top-24 size-72 rounded-full bg-accent-100 opacity-35 blur-3xl dark:bg-accent-500/8 dark:opacity-100" />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:items-center">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Chip color="blue" variant="caption">
                {activeBank.title} · 共 {total} 题
              </Chip>
              {activeBankSession ? (
                <span className="text-caption-1-medium text-text-tertiary tabular">
                  上次停在第 {activeBankSession.currentIndex + 1}/{activeBankSession.questionIds.length} 题
                </span>
              ) : null}
            </div>

            <h1 className="text-title-1-semibold leading-snug text-text-primary sm:text-display-4-semibold">
              {activeBankSession
                ? activeBankSession.kind === "mock"
                  ? "有一场模拟考试正在进行"
                  : `还剩 ${unansweredCount} 题未做，接着刷完它`
                : zeroAttempted
                  ? "打开就刷，先把未做题过一遍"
                  : unansweredCount > 0
                    ? `已覆盖 ${coverage}%，还剩 ${unansweredCount} 题未做`
                    : "整库已刷完，聚焦错题与模考"}
            </h1>

            <p className="mt-2 max-w-xl text-body-2-regular text-text-secondary sm:text-body-regular">
              {activeBankSession?.kind === "mock" && activeBankSession.deadlineAt
                ? `截止 ${new Date(activeBankSession.deadlineAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}，刷新页面后继续计时。`
                : wrongCount > 0
                  ? `当前有 ${wrongCount} 道待清错题，随时可切到背题或模考检验。`
                  : "各题库进度与会话独立保存在本机，退出后下次直接接着刷。"}
            </p>

            {/* 移动端紧凑横向进度条 */}
            <div className="mt-4 lg:hidden">
              <div className="mb-1.5 flex items-center justify-between text-caption-1-medium tabular">
                <span className="text-text-secondary">
                  已刷 {projection.attempted} / {total}（{coverage}%）
                </span>
                <span className={wrongCount > 0 ? "text-status-rose-text" : "text-text-tertiary"}>
                  待清错题 {wrongCount}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                <div
                  className="h-full rounded-full bg-accent-600 transition-[width] duration-500"
                  style={{ width: `${coverage}%` }}
                />
              </div>
            </div>

            {/* 唯一主 CTA */}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button size="medium" leadingIcon={RiPlayCircleLine} onClick={handlePrimaryCta} className="w-full sm:w-auto">
                {activeBankSession
                  ? activeBankSession.kind === "mock"
                    ? "继续模拟考试"
                    : "继续练习"
                  : unansweredCount > 0
                    ? "开始刷未做题"
                    : "选择练习模式"}
              </Button>
            </div>

            {/* 最多 2-3 个轻量次级文字入口 */}
            <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-2-medium text-text-secondary">
              {unansweredCount > 0 ? (
                <button
                  type="button"
                  onClick={startUnanswered}
                  className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-text-primary"
                >
                  <RiCheckDoubleLine className="size-4 text-text-tertiary" aria-hidden />
                  只刷未做
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => navigate("/mock")}
                className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-text-primary"
              >
                <RiTimerLine className="size-4 text-text-tertiary" aria-hidden />
                模拟考试
              </button>
              {hasCram ? (
                <button
                  type="button"
                  onClick={() => navigate("/cram")}
                  className="inline-flex cursor-pointer items-center gap-1 text-text-accent transition-opacity hover:opacity-80"
                >
                  <RiArticleLine className="size-4" aria-hidden />
                  考前速记
                </button>
              ) : null}
            </div>
          </div>

          {/* 桌面端覆盖率圆环 */}
          <div className="hidden flex-col items-center justify-center lg:flex">
            <div className="relative flex size-40 items-center justify-center">
              <svg viewBox="0 0 120 120" className="size-36 -rotate-90" aria-hidden>
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="9"
                  className="stroke-background-tertiary-default"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - coverage / 100)}
                  className="stroke-accent-500 transition-[stroke-dashoffset] duration-500"
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span className="text-display-4-semibold text-text-primary tabular">{coverage}%</span>
                <span className="mt-0.5 text-caption-2-medium text-text-tertiary">题库覆盖</span>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-3 text-caption-1-medium text-text-tertiary tabular">
              <span>
                已刷 {projection.attempted} / {total}
              </span>
              <span aria-hidden>·</span>
              <span className={wrongCount > 0 ? "text-status-rose-text" : undefined}>
                待清错题 {wrongCount}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 4 张可点击 KPI 卡 */}
      <section aria-label="核心指标" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <KpiCard
          icon={RiBookOpenLine}
          label="剩余未做"
          value={`${unansweredCount}`}
          meta={zeroAttempted ? "—" : unansweredCount === 0 ? "已刷完" : "去刷未做"}
          tone={!zeroAttempted && unansweredCount === 0 ? "lime" : "neutral"}
          onClick={startUnanswered}
        />
        <KpiCard
          icon={RiErrorWarningLine}
          label="待清错题"
          value={zeroAttempted ? "—" : `${wrongCount}`}
          meta={zeroAttempted ? "—" : wrongCount > 0 ? "待清零" : "已清空"}
          tone={zeroAttempted ? "neutral" : wrongCount > 0 ? "rose" : "lime"}
          onClick={() => navigate("/mistakes")}
        />
        <KpiCard
          icon={RiSparklingLine}
          label="当前正确率"
          value={zeroAttempted ? "—" : `${projection.accuracy}%`}
          meta={zeroAttempted ? "—" : `${projection.correct}/${projection.attempted} 题`}
          tone={zeroAttempted ? "neutral" : projection.accuracy >= 80 ? "lime" : "neutral"}
          onClick={() => navigate("/progress")}
        />
        <KpiCard
          icon={RiTimerLine}
          label="最近模考"
          value={recentExam ? `${recentExamScore}%` : "—"}
          meta={recentExam ? `${formatShortDate(recentExam.at)} · ${recentExam.correct}/${recentExam.totalQuestions}` : "—"}
          tone={recentExam ? (recentExamScore >= 60 ? "lime" : "rose") : "neutral"}
          onClick={() => navigate(recentExam ? `/result?examId=${encodeURIComponent(recentExam.eventId)}` : "/mock")}
        />
      </section>

      {/* 移动端轻量快捷冲刺条 */}
      <section aria-label="快捷冲刺" className="grid grid-cols-4 gap-2 lg:hidden">
        <QuickChip icon={RiCheckDoubleLine} label="只刷未做" onClick={startUnanswered} />
        <QuickChip icon={RiEyeLine} label="背题速览" onClick={startStudyMode} />
        <QuickChip icon={RiErrorWarningLine} label="错题重练" onClick={() => navigate("/mistakes")} />
        <QuickChip icon={RiTimerLine} label="模拟考试" onClick={() => navigate("/mock")} />
      </section>

      {/* 桌面端中栏：2 列等高铺满 */}
      <div className="hidden gap-6 lg:grid lg:grid-cols-2 lg:items-stretch">
        <Panel className="flex h-full flex-col p-6">
          <SectionHeading
            title="快捷冲刺"
            description="挑一种最顺手的方式直接开刷。"
            action={<LinkButton href="#/practice">全部模式</LinkButton>}
          />
          <div className="grid flex-1 grid-cols-2 gap-3">
            <SprintCard
              icon={RiCheckDoubleLine}
              title="只刷未做"
              description={unansweredCount > 0 ? `跳过已做题，直奔剩余 ${unansweredCount} 题。` : "当前题库已全部作答。"}
              meta={unansweredCount > 0 ? `剩 ${unansweredCount} 题` : "去选模式"}
              onClick={startUnanswered}
              tone="accent"
            />
            <SprintCard
              icon={RiEyeLine}
              title="背题速览"
              description="直接显示答案与解析，适合考前快速过眼。"
              meta="不计入错题"
              onClick={startStudyMode}
              tone="purple"
            />
            <SprintCard
              icon={RiErrorWarningLine}
              title="错题重练"
              description={wrongCount > 0 ? "集中清掉本库错题，答对后自动移出。" : "目前没有待清错题。"}
              meta={zeroAttempted ? "—" : `${wrongCount} 题`}
              onClick={() => navigate("/mistakes")}
              tone="rose"
            />
            <SprintCard
              icon={RiTimerLine}
              title="模拟考试"
              description={`默认 ${mockCount} 题 / ${mockMinutes} 分钟，交卷后统一批改。`}
              meta="计时自测"
              onClick={() => navigate("/mock")}
              tone="orange"
            />
          </div>
        </Panel>

        <Panel className="flex h-full flex-col p-6">
          <SectionHeading
            title="最近模考记录"
            description={recentExams.length > 0 ? `最近 ${recentExams.length} 场成绩` : "考前测一次摸清底数"}
            action={<LinkButton href="#/mock">去模考</LinkButton>}
          />
          {recentExams.length > 0 ? (
            <div className="flex flex-1 flex-col gap-2.5">
              {recentExams.map((exam) => {
                const score = percent(exam.correct, exam.totalQuestions);
                const passed = score >= 60;
                return (
                  <button
                    key={exam.eventId}
                    type="button"
                    onClick={() => navigate(`/result?examId=${encodeURIComponent(exam.eventId)}`)}
                    className="group flex cursor-pointer items-center gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-3 text-start transition-colors hover:border-border-button-hover hover:bg-background-primary-hover"
                  >
                    <div
                      className={cx(
                        "flex size-12 shrink-0 flex-col items-center justify-center rounded-xl tabular",
                        passed
                          ? "bg-status-lime-background text-status-lime-text"
                          : "bg-status-rose-background text-status-rose-text",
                      )}
                    >
                      <span className="text-body-semibold leading-none">{score}%</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-body-2-semibold text-text-primary tabular">
                        {exam.correct} / {exam.totalQuestions} 题正确
                      </p>
                      <p className="mt-0.5 text-caption-1-regular text-text-tertiary tabular">
                        {formatDateTime(exam.at)} · 用时 {Math.max(1, Math.round(exam.durationMs / 60000))} 分钟
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-caption-1-semibold text-text-tertiary transition-colors group-hover:text-text-primary">
                      复盘
                      <RiArrowRightLine className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border-button-default px-6 py-10 text-center">
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-background-secondary-default text-foreground-icon-secondary">
                <RiTimerLine className="size-5" aria-hidden />
              </span>
              <p className="text-body-2-semibold text-text-primary">还没有模拟考试记录</p>
              <p className="mt-1 text-caption-1-regular text-text-tertiary">
                默认 {mockCount} 题 / {mockMinutes} 分钟，随时可开测。
              </p>
              <Button className="mt-4" size="small" variant="secondary" onClick={() => navigate("/mock")}>
                去测一次
              </Button>
            </div>
          )}
        </Panel>
      </div>

      {/* 章节掌握度 */}
      <Panel className="min-w-0 p-5 sm:p-6">
        <SectionHeading
          title="章节掌握度"
          description={
            chapterSort === "catalog"
              ? "按目录顺序排列，点击任意章节直接进入练习。"
              : "按覆盖率升序排列，点击任意章节直接进入练习。"
          }
          action={
            <div className="flex shrink-0 items-center rounded-xl bg-background-secondary-default p-1 text-caption-1-medium">
              <button
                type="button"
                onClick={() => setChapterSort("catalog")}
                className={cx(
                  "cursor-pointer whitespace-nowrap rounded-lg px-2 py-1 transition-colors sm:px-2.5",
                  chapterSort === "catalog"
                    ? "bg-background-primary-default text-text-primary shadow-2xs"
                    : "text-text-tertiary hover:text-text-primary",
                )}
              >
                目录顺序
              </button>
              <button
                type="button"
                onClick={() => setChapterSort("coverage")}
                className={cx(
                  "cursor-pointer whitespace-nowrap rounded-lg px-2 py-1 transition-colors sm:px-2.5",
                  chapterSort === "coverage"
                    ? "bg-background-primary-default text-text-primary shadow-2xs"
                    : "text-text-tertiary hover:text-text-primary",
                )}
              >
                覆盖率升序
              </button>
            </div>
          }
        />
        <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-4">
          {visibleChapters.map((row) => (
            <button
              key={row.chapter.chapterId}
              type="button"
              className="block w-full min-w-0 cursor-pointer rounded-xl p-1.5 text-start transition-colors hover:bg-background-secondary-default"
              onClick={() => navigate(`/practice?mode=chapter&chapter=${row.chapter.chapterId}`)}
            >
              <ProgressRow
                label={row.chapter.title}
                meta={
                  row.attempts > 0
                    ? `${row.attempted}/${row.total} 题 · ${row.accuracy}% 正确`
                    : `0/${row.total} 题 · 未开始`
                }
                value={percent(row.attempted, row.total)}
              />
            </button>
          ))}
        </div>
        {hasMoreChapters ? (
          <div className="mt-4 flex justify-center">
            <Button variant="ghost" size="small" onClick={() => setShowAllChapters((prev) => !prev)}>
              {showAllChapters ? "收起部分章节" : `展开全部 ${allChapterRows.length} 个章节`}
            </Button>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  meta,
  tone,
  onClick,
}: {
  icon: typeof RiBookOpenLine;
  label: string;
  value: string;
  meta: string;
  tone: "neutral" | "lime" | "rose";
  onClick: () => void;
}) {
  const pillClass =
    tone === "lime"
      ? "bg-status-lime-background text-status-lime-text"
      : tone === "rose"
        ? "bg-status-rose-background text-status-rose-text"
        : "bg-background-secondary-default text-text-tertiary";

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-w-0 cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 text-start shadow-card transition-colors hover:border-border-button-hover hover:bg-background-primary-hover"
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-background-secondary-default text-foreground-icon-secondary">
          <Icon className="size-4.5" aria-hidden />
        </span>
        <RiArrowRightLine
          className="size-4 text-text-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
          aria-hidden
        />
      </div>
      <div className="min-w-0">
        <p className="text-caption-1-medium text-text-secondary">{label}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-2">
          <span className="text-title-1-semibold text-text-primary tabular">{value}</span>
          <span className={cx("rounded-full px-2 py-0.5 text-caption-2-medium tabular", pillClass)}>{meta}</span>
        </div>
      </div>
    </button>
  );
}

function QuickChip({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof RiBookOpenLine;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[56px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-border-button-default bg-background-primary-default px-1 py-2 text-[11px] font-medium text-text-secondary shadow-2xs transition-colors hover:border-border-button-hover hover:text-text-primary"
    >
      <Icon className="size-4.5 text-foreground-icon-secondary" aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );
}

function SprintCard({
  icon: Icon,
  title,
  description,
  meta,
  onClick,
  tone,
}: {
  icon: typeof RiBookOpenLine;
  title: string;
  description: string;
  meta: string;
  onClick: () => void;
  tone: "accent" | "purple" | "rose" | "orange";
}) {
  const tones = {
    accent: "bg-background-accent-subtle text-text-accent",
    purple: "bg-status-purple-background text-status-purple-text",
    rose: "bg-status-rose-background text-status-rose-text",
    orange: "bg-status-orange-background text-status-orange-text",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full cursor-pointer flex-col items-start rounded-2xl border border-border-button-default bg-background-secondary-default p-4 text-start transition-colors hover:border-border-button-hover hover:bg-background-primary-hover"
    >
      <span className={cx("mb-3 flex size-9 items-center justify-center rounded-xl", tones[tone])}>
        <Icon className="size-4.5" aria-hidden />
      </span>
      <span className="text-body-2-semibold text-text-primary">{title}</span>
      <span className="mt-1 text-caption-1-regular leading-relaxed text-text-secondary">{description}</span>
      <span className="mt-auto flex items-center gap-1 pt-3 text-caption-1-semibold text-text-tertiary tabular">
        {meta}
        <RiArrowRightLine className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </button>
  );
}
