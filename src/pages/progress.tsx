import { useMemo, useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowRightSLine,
  RiArrowUpSLine,
  RiBarChartBoxLine,
  RiBookOpenLine,
  RiErrorWarningLine,
  RiLightbulbFlashLine,
  RiPlayCircleLine,
  RiTimerLine,
  RiTodoLine,
} from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { LinkButton } from "@/components/base/buttons/link-button";
import { Select, SelectItem } from "@/components/base/select/select";
import { toast } from "@/components/base/toast/toast";
import { useStore } from "@/store/app-store";
import { cardsForBank } from "@/lib/bank";
import { navigate } from "@/lib/router";
import { formatDateTime, percent } from "@/lib/scoring";
import type { BankChapter } from "@/lib/types";
import { EmptyState, Panel, PageHeader, ProgressRow, SectionHeading } from "@/ui/common";
import { cx } from "@/utils/cx";

type ChapterSort = "order" | "accuracy-asc" | "unanswered-desc";

export function ProgressPage() {
  const { state, projection, globalStats, activeBank, actions } = useStore();
  const [chapterSort, setChapterSort] = useState<ChapterSort>("order");

  const bankCards = useMemo(() => cardsForBank(activeBank.bankId), [activeBank.bankId]);
  const allDailyZero = useMemo(() => globalStats.daily.every((day) => day.count === 0), [globalStats.daily]);
  const [rhythmOpen, setRhythmOpen] = useState(() => !allDailyZero);
  const maxDaily = Math.max(1, ...globalStats.daily.map((day) => day.count));

  const chapterRows = useMemo(
    () =>
      activeBank.chapters.map((chapter, orderIndex) => {
        const questions = activeBank.questions.filter((question) => question.chapterId === chapter.chapterId);
        const stats = questions.map((question) => projection.statsByQuestion.get(question.questionId)).filter(Boolean);
        const attempted = stats.filter((stat) => (stat?.attempts ?? 0) > 0).length;
        const attempts = stats.reduce((sum, stat) => sum + (stat?.attempts ?? 0), 0);
        const correct = stats.reduce((sum, stat) => sum + (stat?.correct ?? 0), 0);
        const unanswered = Math.max(0, questions.length - attempted);
        return {
          chapter,
          orderIndex,
          attempted,
          unanswered,
          total: questions.length,
          attempts,
          accuracy: attempts > 0 ? percent(correct, attempts) : null,
        };
      }),
    [activeBank.chapters, activeBank.questions, projection.statsByQuestion],
  );

  const sortedChapterRows = useMemo(() => {
    const copy = [...chapterRows];
    if (chapterSort === "accuracy-asc") {
      copy.sort((a, b) => {
        if (a.accuracy === null && b.accuracy === null) return a.orderIndex - b.orderIndex;
        if (a.accuracy === null) return 1;
        if (b.accuracy === null) return -1;
        return a.accuracy - b.accuracy || b.unanswered - a.unanswered;
      });
    } else if (chapterSort === "unanswered-desc") {
      copy.sort((a, b) => b.unanswered - a.unanswered || a.orderIndex - b.orderIndex);
    }
    return copy;
  }, [chapterRows, chapterSort]);

  const weakestChapter = useMemo(() => {
    const attemptedRows = chapterRows.filter((row) => row.attempts > 0 && row.accuracy !== null);
    if (attemptedRows.length > 0) {
      return [...attemptedRows].sort((a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100) || b.unanswered - a.unanswered)[0]?.chapter ?? null;
    }
    const unansweredRows = chapterRows.filter((row) => row.total > 0);
    return [...unansweredRows].sort((a, b) => b.unanswered - a.unanswered)[0]?.chapter ?? null;
  }, [chapterRows]);

  const categoryRows = useMemo(
    () =>
      [...new Set(activeBank.chapters.map((chapter) => chapter.category))].map((category) => {
        const chapters = activeBank.chapters.filter((chapter) => chapter.category === category);
        const questions = activeBank.questions.filter((question) => chapters.some((chapter) => chapter.chapterId === question.chapterId));
        const stats = questions.map((question) => projection.statsByQuestion.get(question.questionId)).filter(Boolean);
        const attempts = stats.reduce((sum, stat) => sum + (stat?.attempts ?? 0), 0);
        const correct = stats.reduce((sum, stat) => sum + (stat?.correct ?? 0), 0);
        const attempted = stats.filter((stat) => (stat?.attempts ?? 0) > 0).length;
        return {
          category,
          attempted,
          attempts,
          total: questions.length,
          accuracy: attempts > 0 ? percent(correct, attempts) : null,
        };
      }),
    [activeBank.chapters, activeBank.questions, projection.statsByQuestion],
  );

  const remainingQuestions = Math.max(0, activeBank.collected - projection.attempted);

  function startChapter(chapter: BankChapter) {
    const created = actions.startSession({
      kind: "practice",
      mode: "chapter",
      bankId: activeBank.bankId,
      chapterId: chapter.chapterId,
      count: chapter.questionCount,
      resume: true,
      title: chapter.title,
    });
    if (!created) {
      toast.error("无法开始该章节");
      return;
    }
    navigate("/session");
  }

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Progress"
        title="学习进度"
        description="覆盖率、正确率与错题都来自本机记录；登录后可同步到云端，且不会向管理员展示你的逐题作答。"
        actions={
          <>
            {weakestChapter ? (
              <Button size="small" leadingIcon={RiPlayCircleLine} onClick={() => startChapter(weakestChapter)}>
                去刷最薄弱章节
              </Button>
            ) : null}
            <LinkButton href="#/settings">数据与备份</LinkButton>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Panel className="p-5">
          <p className="flex items-center gap-2 text-caption-1-medium text-text-tertiary"><RiBookOpenLine className="size-4" aria-hidden /> 题库覆盖</p>
          <p className="mt-2 text-display-4-semibold text-text-primary tabular">{percent(projection.attempted, activeBank.collected)}%</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary tabular">{projection.attempted} / {activeBank.collected} 题</p>
        </Panel>
        <Panel className="p-5">
          <p className="flex items-center gap-2 text-caption-1-medium text-text-tertiary"><RiTodoLine className="size-4" aria-hidden /> 剩余未做</p>
          <p className="mt-2 text-display-4-semibold text-text-primary tabular">{remainingQuestions}</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary tabular">共 {activeBank.collected} 题</p>
        </Panel>
        <Panel className="p-5">
          <p className="flex items-center gap-2 text-caption-1-medium text-text-tertiary"><RiBarChartBoxLine className="size-4" aria-hidden /> 累计正确率</p>
          <p className={cx("mt-2 text-display-4-semibold tabular", projection.attempted > 0 ? "text-text-primary" : "text-text-tertiary")}>
            {projection.attempted > 0 ? `${projection.accuracy}%` : "—"}
          </p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary tabular">
            {projection.attempted > 0 ? `${projection.correct} 次正确作答` : "暂无作答记录"}
          </p>
        </Panel>
        <Panel className="p-5">
          <p className="flex items-center gap-2 text-caption-1-medium text-text-tertiary"><RiErrorWarningLine className="size-4" aria-hidden /> 待巩固</p>
          <p className="mt-2 text-display-4-semibold text-text-primary tabular">{projection.wrongQuestionIds.length}</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary">
            {bankCards.length > 0 ? `错题 · ${projection.dueCardIds.length} 张卡到期` : "当前题库错题"}
          </p>
        </Panel>
      </div>

      <Panel className="p-5 sm:p-6">
        <SectionHeading title="分类掌握" description="按分类汇总。" />
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          {categoryRows.map((row) => (
            <ProgressRow
              key={row.category}
              label={row.category}
              meta={row.accuracy !== null ? `${row.attempted}/${row.total} · ${row.accuracy}%` : `${row.attempted}/${row.total} · —`}
              value={percent(row.attempted, row.total)}
              tone={row.accuracy === null ? "accent" : row.accuracy >= 80 ? "lime" : row.accuracy >= 60 ? "accent" : "rose"}
            />
          ))}
        </div>
        {bankCards.length > 0 ? (
          <div className="mt-5 flex items-center gap-2 rounded-2xl bg-background-secondary-default p-3">
            <RiLightbulbFlashLine className="size-4 shrink-0 text-accent-600" aria-hidden />
            <p className="text-caption-1-medium text-text-secondary">
              还有 {projection.dueCardIds.length} / {bankCards.length} 张知识卡待复习。
            </p>
          </div>
        ) : null}
      </Panel>

      <Panel className="p-5 sm:p-6">
        <SectionHeading
          title="章节明细"
          description="点击任意章节行可直接进入该章练习。"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="章节排序"
                className="w-40"
                selectedKey={chapterSort}
                onSelectionChange={(key) => setChapterSort(String(key) as ChapterSort)}
              >
                <SelectItem id="order">目录顺序</SelectItem>
                <SelectItem id="accuracy-asc">正确率从低到高</SelectItem>
                <SelectItem id="unanswered-desc">未做题最多</SelectItem>
              </Select>
              <LinkButton href="#/bank">去题库</LinkButton>
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-start">
            <thead>
              <tr className="border-b border-separator-border text-caption-1-semibold uppercase tracking-[0.08em] text-text-tertiary">
                <th className="py-2 pe-3 text-start">章节</th>
                <th className="px-3 py-2 text-start">分类</th>
                <th className="px-3 py-2 text-end">覆盖</th>
                <th className="px-3 py-2 text-end">作答</th>
                <th className="px-3 py-2 text-end">正确率</th>
                <th className="ps-3 py-2 text-end">操作</th>
              </tr>
            </thead>
            <tbody>
              {sortedChapterRows.map((row) => (
                <tr
                  key={row.chapter.chapterId}
                  onClick={() => startChapter(row.chapter)}
                  className="cursor-pointer border-b border-separator-border transition-colors last:border-b-0 hover:bg-background-secondary-default/60"
                >
                  <td className="max-w-[360px] py-3 pe-3 text-body-2-medium text-text-primary">{row.chapter.title}</td>
                  <td className="px-3 py-3">
                    <Chip color="soft" variant="caption">{row.chapter.category}</Chip>
                  </td>
                  <td className="px-3 py-3 text-end text-body-2-regular text-text-secondary tabular">{row.attempted}/{row.total}</td>
                  <td className="px-3 py-3 text-end text-body-2-regular text-text-secondary tabular">{row.attempts}</td>
                  <td
                    className={cx(
                      "px-3 py-3 text-end text-body-2-medium tabular",
                      row.accuracy === null ? "text-text-tertiary" : "text-text-primary",
                    )}
                  >
                    {row.accuracy !== null ? `${row.accuracy}%` : "—"}
                  </td>
                  <td className="ps-3 py-3 text-end">
                    <button
                      type="button"
                      className="cursor-pointer text-caption-1-semibold text-text-accent hover:opacity-80"
                      onClick={(event) => {
                        event.stopPropagation();
                        startChapter(row.chapter);
                      }}
                    >
                      练这一章
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <SectionHeading title="模拟考试记录" description="保留已完成的模拟考试成绩与用时；带「可复盘」标记的记录可点击查看原卷。" />
        {projection.examHistory.length === 0 ? (
          <EmptyState icon={RiTimerLine} title="还没有考试记录" description="完成一场模拟考试后，这里会保留成绩与用时。" actionLabel="去模拟" onAction={() => navigate("/mock")} />
        ) : (
          <div className="flex flex-col gap-3">
            {projection.examHistory.map((exam) => {
              const examRecord = exam as typeof exam & { id?: string; sessionId?: string };
              const snapshotId =
                (examRecord.sessionId && state.examHistory?.[examRecord.sessionId] ? examRecord.sessionId : null) ??
                (examRecord.id && state.examHistory?.[examRecord.id] ? examRecord.id : null) ??
                (state.examHistory?.[exam.eventId] ? exam.eventId : null) ??
                Object.values(state.examHistory ?? {}).find((item) => item.examEventId === exam.eventId)?.id ??
                null;
              const content = (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-body-2-semibold text-text-primary">{formatDateTime(exam.at)}</p>
                      {snapshotId ? (
                        <Chip color="blue" variant="caption">可复盘</Chip>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-caption-1-medium text-text-tertiary">
                      {exam.answered}/{exam.totalQuestions} 题已答 · 用时 {Math.max(1, Math.round(exam.durationMs / 60000))} 分钟
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cx("text-title-2-semibold tabular", exam.answered > 0 ? "text-text-primary" : "text-text-tertiary")}>
                      {exam.answered > 0 ? `${exam.accuracy}%` : "—"}
                    </span>
                    <Chip
                      color={exam.answered === 0 ? "neutral" : exam.accuracy >= 80 ? "lime" : exam.accuracy >= 60 ? "yellow" : "rose"}
                      variant="caption"
                    >
                      {exam.correct} 正确
                    </Chip>
                    {snapshotId ? <RiArrowRightSLine className="size-4 text-text-tertiary" aria-hidden /> : null}
                  </div>
                </>
              );
              if (snapshotId) {
                return (
                  <button
                    key={exam.eventId}
                    type="button"
                    onClick={() => navigate(`/result?examId=${encodeURIComponent(snapshotId)}`)}
                    className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default p-4 text-start transition-colors hover:bg-background-secondary-default/60"
                  >
                    {content}
                  </button>
                );
              }
              return (
                <div key={exam.eventId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default p-4">
                  {content}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel className="p-4 sm:p-5">
        <button
          type="button"
          aria-expanded={rhythmOpen}
          onClick={() => setRhythmOpen((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 text-start"
        >
          <div className="min-w-0">
            <p className="text-body-2-semibold text-text-secondary">最近 7 天学习节奏（全库）</p>
            <p className="mt-0.5 text-caption-1-medium text-text-tertiary tabular">
              今日 {globalStats.todayAttempts} / 目标 {state.settings.dailyGoal} 题 · 连续 {globalStats.streakDays} 天
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-caption-1-medium text-text-tertiary">
            {rhythmOpen ? "收起" : "展开"}
            {rhythmOpen ? <RiArrowUpSLine className="size-4" aria-hidden /> : <RiArrowDownSLine className="size-4" aria-hidden />}
          </span>
        </button>

        {rhythmOpen ? (
          <div className="mt-4 border-t border-separator-border pt-4">
            <div className="flex h-44 items-end gap-2 sm:gap-3">
              {globalStats.daily.map((day) => (
                <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-36 w-full flex-col items-center justify-end gap-1">
                    <span className="text-caption-2-medium leading-none text-text-tertiary tabular">{day.count}</span>
                    <div
                      className={cx(
                        "w-full max-w-[48px] rounded-t-xl transition-[height] duration-500",
                        day.count > 0 ? "bg-accent-500" : "bg-background-tertiary-default",
                      )}
                      style={{ height: `${Math.max(6, Math.round((day.count / maxDaily) * 116))}px` }}
                      title={`${day.date} · 全库 ${day.count} 题`}
                    />
                  </div>
                  <span className="whitespace-nowrap text-caption-1-medium text-text-tertiary">{day.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-caption-2-medium text-text-tertiary">
              统计范围：跨全部题库的实际提交作答记录（仅供节奏参考）。
            </p>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
