import { useEffect, useMemo, useState } from "react";
import {
  RiArrowLeftLine,
  RiArrowRightLine,
  RiExternalLinkLine,
  RiEyeOffLine,
  RiLightbulbFlashLine,
  RiPlayCircleLine,
  RiRefreshLine,
  RiSearchLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Select, SelectItem } from "@/components/base/select/select";
import { Chip } from "@/components/base/badges/chip";
import { Tabs, TabList, Tab } from "@/components/base/tabs/tabs";
import { toast } from "@/components/base/toast/toast";
import { useStore } from "@/store/app-store";
import { cardsForBank, getQuestion } from "@/lib/bank";
import { formatOfficialAnswer, isCodeQuestion } from "@/lib/format";
import { navigate, routeQuery, useRoute } from "@/lib/router";
import { percent } from "@/lib/scoring";
import { srsNext } from "@/lib/session";
import { useKeyboardShortcuts } from "@/lib/shortcuts";
import type { BankChapter } from "@/lib/types";
import type { CardRating } from "@/shared/api";
import { EmptyState, Panel, PageHeader, ProgressRow, SectionHeading } from "@/ui/common";

const SEARCH_PAGE_SIZE = 30;

function openAboutModal() {
  window.dispatchEvent(new CustomEvent("studydeck:open-about"));
}

function formatIntervalPreview(intervalDays: number): string {
  const minutes = Math.round(intervalDays * 24 * 60);
  if (minutes < 60) return `${Math.max(1, minutes)} 分钟后`;
  if (intervalDays < 1) return `${Math.max(1, Math.round(intervalDays * 24))} 小时后`;
  const days = Math.round(intervalDays);
  if (days < 30) return `${days} 天后`;
  const months = Math.round(days / 30);
  return `${months} 个月后`;
}

export function BankPage() {
  const { projection, actions, activeBank } = useStore();
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(SEARCH_PAGE_SIZE);

  useEffect(() => {
    setCategory("");
    setSearch("");
    setVisibleCount(SEARCH_PAGE_SIZE);
  }, [activeBank.bankId]);

  const categories = useMemo(() => [...new Set(activeBank.chapters.map((chapter) => chapter.category))], [activeBank]);
  const chapterById = useMemo(
    () => new Map(activeBank.chapters.map((chapter) => [chapter.chapterId, chapter])),
    [activeBank.chapters],
  );
  const normalized = search.trim();
  const query = normalized.toLowerCase();

  useEffect(() => {
    setVisibleCount(SEARCH_PAGE_SIZE);
  }, [query, category]);

  const chapters = useMemo(
    () =>
      activeBank.chapters.filter(
        (chapter) =>
          (!category || chapter.category === category) &&
          (!query || chapter.title.toLowerCase().includes(query)),
      ),
    [activeBank.chapters, category, query],
  );

  const allQuestionResults = useMemo(() => {
    if (!query) return [];
    const allowedChapterIds = category
      ? new Set(activeBank.chapters.filter((chapter) => chapter.category === category).map((chapter) => chapter.chapterId))
      : null;
    return activeBank.questions.filter((question) => {
      if (allowedChapterIds && !allowedChapterIds.has(question.chapterId)) return false;
      if (question.stem.toLowerCase().includes(query)) return true;
      if (question.sourceTitle.toLowerCase().includes(query)) return true;
      if (question.options.some((option) => option.text.toLowerCase().includes(query))) return true;
      if (question.explanation && question.explanation.toLowerCase().includes(query)) return true;
      return false;
    });
  }, [activeBank.chapters, activeBank.questions, category, query]);

  const questionResults = allQuestionResults.slice(0, visibleCount);
  const remainingResults = allQuestionResults.length - questionResults.length;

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
        eyebrow="Question bank"
        title="题库浏览"
        description={`${activeBank.title} · ${activeBank.collected} 题 / ${activeBank.chapters.length} 个来源章节。${activeBank.coverageNote}`}
        actions={
          <Button leadingIcon={RiPlayCircleLine} onClick={() => navigate("/practice")}>
            开始练习
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Panel className="p-4">
          <p className="text-caption-1-medium text-text-tertiary">已采集</p>
          <p className="mt-1 text-title-2-semibold text-text-primary tabular">{activeBank.collected}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-caption-1-medium text-text-tertiary">题型分布</p>
          <p className="mt-1 text-body-2-semibold text-text-primary">
            单选 {activeBank.stats.single} · 判断 {activeBank.stats.judgment} · 多选 {activeBank.stats.multiple}
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="text-caption-1-medium text-text-tertiary">已覆盖</p>
          <p className="mt-1 text-title-2-semibold text-text-primary tabular">{percent(projection.attempted, activeBank.collected)}%</p>
        </Panel>
      </div>

      <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <Input
          label="搜索题目"
          value={search}
          onChange={(value) => setSearch(value)}
          leadingIcon={RiSearchLine}
          placeholder="输入题干、选项、解析或来源"
          className="flex-1"
        />
        <Select
          label="分类"
          className="sm:w-52"
          selectedKey={category || "all"}
          onSelectionChange={(key) => setCategory(String(key) === "all" ? "" : String(key))}
        >
          <SelectItem id="all">全部分类</SelectItem>
          {categories.map((item) => (
            <SelectItem id={item} key={item}>
              {item}
            </SelectItem>
          ))}
        </Select>
      </Panel>

      {normalized ? (
        <Panel className="p-5 sm:p-6">
          <SectionHeading
            title={`搜索结果 · 共 ${allQuestionResults.length} 题`}
            description={
              allQuestionResults.length > 0
                ? `已显示 ${questionResults.length} / ${allQuestionResults.length} 条；同时匹配题干、选项、解析与来源（忽略大小写）。`
                : "同时匹配题干、选项、解析与来源（忽略大小写）。"
            }
          />
          {allQuestionResults.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-body-2-regular text-text-tertiary">当前筛选下暂无匹配的题目。</p>
              <Button
                size="small"
                variant="secondary"
                onClick={() => {
                  setSearch("");
                  setCategory("");
                }}
              >
                重置筛选
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-col divide-y divide-separator-border">
                {questionResults.map((question) => {
                  const chapter = chapterById.get(question.chapterId);
                  const codeQuestion = isCodeQuestion(question, activeBank.preserveLineBreaks);
                  return (
                    <div key={question.questionId} className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Chip color="soft" variant="caption">
                            {question.type === "judgment" ? "判断" : question.type === "multiple" ? "多选" : "单选"}
                          </Chip>
                          <span className="truncate text-caption-1-medium text-text-tertiary">{question.sourceTitle}</span>
                        </div>
                        {chapter ? (
                          <Button size="xs" variant="secondary" onClick={() => startChapter(chapter)}>
                            练这章
                          </Button>
                        ) : null}
                      </div>
                      {codeQuestion ? (
                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-xl border border-separator-border bg-background-secondary-default p-3 font-mono text-[13px] leading-relaxed text-text-primary">
                          {question.stem}
                        </pre>
                      ) : (
                        <p className="mt-1.5 whitespace-pre-wrap text-body-2-medium text-text-primary">{question.stem}</p>
                      )}
                      <p className="mt-1.5 text-caption-1-medium text-text-secondary">
                        官方答案：{formatOfficialAnswer(question)}
                      </p>
                      {question.explanation ? (
                        <p className="mt-1.5 whitespace-pre-line text-caption-1-medium text-text-secondary">
                          <strong>官方解析：</strong>{question.explanation}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {remainingResults > 0 ? (
                <div className="mt-4 flex justify-center">
                  <Button
                    size="small"
                    variant="secondary"
                    onClick={() => setVisibleCount((prev) => prev + SEARCH_PAGE_SIZE)}
                  >
                    加载更多（剩余 {remainingResults} 题）
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </Panel>
      ) : null}

      {chapters.length === 0 ? (
        <Panel>
          <EmptyState
            icon={RiSearchLine}
            title="当前筛选下暂无内容"
            description="没有找到匹配的章节，可以尝试清空关键词或重置分类筛选。"
            actionLabel="重置筛选"
            onAction={() => {
              setCategory("");
              setSearch("");
            }}
          />
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {chapters.map((chapter) => {
            const questions = activeBank.questions.filter((question) => question.chapterId === chapter.chapterId);
            const attempted = questions.filter((question) => (projection.statsByQuestion.get(question.questionId)?.attempts ?? 0) > 0).length;
            const attempts = questions.reduce((sum, question) => sum + (projection.statsByQuestion.get(question.questionId)?.attempts ?? 0), 0);
            const correct = questions.reduce((sum, question) => sum + (projection.statsByQuestion.get(question.questionId)?.correct ?? 0), 0);
            return (
              <Panel key={chapter.chapterId} className="flex h-full flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <Chip color="soft" variant="caption">
                    {chapter.category}
                  </Chip>
                  <span className="shrink-0 text-caption-1-medium text-text-tertiary tabular">{questions.length} 题</span>
                </div>
                <h2 className="mt-3 text-body-semibold leading-relaxed text-text-primary">{chapter.title}</h2>
                <div className="mt-auto pt-4">
                  <ProgressRow
                    label="覆盖率"
                    meta={attempts > 0 ? `${attempted}/${questions.length} · ${percent(correct, attempts)}% 正确` : `${attempted}/${questions.length} · —`}
                    value={percent(attempted, questions.length)}
                  />
                  <Button className="mt-4 w-full" size="small" variant="secondary" leadingIcon={RiPlayCircleLine} onClick={() => startChapter(chapter)}>
                    {attempted === 0 ? "练这一章" : attempted >= questions.length ? "从头回看" : "继续这一章"}
                  </Button>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <Panel className="flex flex-col gap-2 p-5 text-body-2-regular text-text-secondary sm:flex-row sm:items-center sm:justify-between">
        <p>题目与选项编号按内容稳定生成，选项顺序变化不会影响历史作答含义。</p>
        <a
          className="inline-flex shrink-0 items-center gap-1 text-caption-1-semibold text-text-accent hover:opacity-80"
          href={activeBank.sourceUrl}
          target="_blank"
          rel="noreferrer"
        >
          官方来源
          <RiExternalLinkLine className="size-3.5" aria-hidden />
        </a>
      </Panel>

      <div className="py-1 text-center">
        <button
          type="button"
          className="cursor-pointer text-caption-1-medium text-text-tertiary underline-offset-4 hover:text-text-secondary hover:underline"
          onClick={openAboutModal}
        >
          题目有误或想加新题库？反馈给我
        </button>
      </div>
    </div>
  );
}

const RATING_OPTIONS: ReadonlyArray<{ rating: CardRating; label: string; keyHint: string; variant?: "primary" | "secondary" }> = [
  { rating: "again", label: "忘了", keyHint: "1", variant: "secondary" },
  { rating: "hard", label: "模糊", keyHint: "2", variant: "secondary" },
  { rating: "good", label: "记得", keyHint: "3", variant: "primary" },
  { rating: "easy", label: "秒杀", keyHint: "4", variant: "secondary" },
];

export function CardsPage() {
  const { projection, actions, activeBank } = useStore();
  const route = useRoute();
  const requestedCardId = useMemo(() => routeQuery(route).get("card")?.trim() || "", [route]);
  const [mode, setMode] = useState("due");
  const [category, setCategory] = useState("");
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const bankCards = useMemo(() => cardsForBank(activeBank.bankId), [activeBank.bankId]);
  const categories = useMemo(() => [...new Set(bankCards.map((card) => card.category))], [bankCards]);
  const cards = useMemo(
    () =>
      bankCards.filter(
        (card) =>
          (!category || card.category === category) &&
          (mode === "all" || projection.dueCardIds.includes(card.cardId)),
      ),
    [bankCards, category, mode, projection.dueCardIds],
  );
  const safeIndex = Math.min(index, Math.max(0, cards.length - 1));
  const card = cards[safeIndex];

  useEffect(() => {
    setCategory("");
    setIndex(0);
    setRevealed(false);
  }, [activeBank.bankId]);

  useEffect(() => {
    if (!requestedCardId || bankCards.length === 0) return;
    const targetIndex = bankCards.findIndex((item) => item.cardId === requestedCardId);
    if (targetIndex === -1) return;
    setMode("all");
    setCategory("");
    setIndex(targetIndex);
    setRevealed(false);
  }, [bankCards, requestedCardId]);

  function goPrev() {
    if (safeIndex <= 0) return;
    setIndex(safeIndex - 1);
    setRevealed(false);
  }

  function goNext() {
    if (safeIndex >= cards.length - 1) return;
    setIndex(safeIndex + 1);
    setRevealed(false);
  }

  function rate(rating: CardRating) {
    if (!card) return;
    actions.rateCard(card.cardId, rating);
    setRevealed(false);
    const label = rating === "again" ? "忘了" : rating === "hard" ? "模糊" : rating === "good" ? "记得" : "秒杀";
    if (mode === "all") {
      const isLast = safeIndex >= cards.length - 1;
      setIndex(isLast ? 0 : safeIndex + 1);
      toast.success("已记录复习", {
        description: isLast ? `${card.title} · ${label}（已是末张，已回到第 1 张）` : `${card.title} · ${label}`,
      });
      return;
    }
    if (safeIndex >= cards.length - 1) {
      setIndex(Math.max(0, cards.length - 2));
    }
    toast.success("已记录复习", { description: `${card.title} · ${label}` });
  }

  useKeyboardShortcuts(
    {
      " ": () => {
        if (!card) return;
        setRevealed((prev) => !prev);
      },
      arrowleft: goPrev,
      arrowright: goNext,
      "1": () => {
        if (revealed) rate("again");
      },
      "2": () => {
        if (revealed) rate("hard");
      },
      "3": () => {
        if (revealed) rate("good");
      },
      "4": () => {
        if (revealed) rate("easy");
      },
    },
    bankCards.length > 0 && Boolean(card),
  );

  if (bankCards.length === 0) {
    return (
      <div className="animate-rise flex flex-col gap-6">
        <PageHeader
          eyebrow="Knowledge cards"
          title="知识卡"
          description="只展示经过核验、且能由本库题目直接支持的知识卡；不会为新题库自动生成内容。"
        />
        <Panel>
          <EmptyState
            icon={RiLightbulbFlashLine}
            title="本库暂无知识卡"
            description={`${activeBank.title} 已纳入练习、模考、错题与进度统计；但没有经过核验的知识卡，不自动生成或借用其他题库的卡片。`}
            actionLabel="去练习本库"
            onAction={() => navigate("/practice")}
          />
        </Panel>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="animate-rise flex flex-col gap-6">
        <PageHeader eyebrow="Knowledge cards" title="知识卡" description="由官方题库事实整理，卡片只陈述题库能够直接支持的内容。" />
        <Panel>
          <EmptyState
            icon={RiLightbulbFlashLine}
            title={category ? "当前筛选下暂无内容" : mode === "due" ? "到期卡片已清空" : "暂无知识卡"}
            description={category ? "当前分类下没有符合条件的知识卡，可重置筛选查看全部。" : "切换到“全部卡片”继续复习，或去做一轮错题。"}
            actionLabel={category ? "重置筛选" : "查看全部卡片"}
            onAction={() => {
              setMode("all");
              setCategory("");
              setIndex(0);
              setRevealed(false);
            }}
          />
        </Panel>
      </div>
    );
  }

  const cardState = projection.cardStates.get(card.cardId);
  const linked = card.questionIds
    .map((id) => getQuestion(id))
    .filter((question): question is NonNullable<typeof question> => Boolean(question));

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Knowledge cards"
        title="知识卡"
        description={`${bankCards.length} 张卡片，覆盖 ${bankCards.reduce((sum, item) => sum + item.questionIds.length, 0)} 条题目关联。所有事实均来自官方题库。`}
        actions={
          <Button
            variant="secondary"
            leadingIcon={RiRefreshLine}
            onClick={() => {
              actions.resetCardState(card.cardId);
              setRevealed(false);
              toast.success("已重置本卡进度", { description: `${card.title} 已恢复为待复习状态。` });
            }}
          >
            重置本卡进度
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          selectedKey={mode}
          onSelectionChange={(key) => {
            setMode(String(key));
            setIndex(0);
            setRevealed(false);
          }}
          className="w-auto"
        >
          <TabList aria-label="卡片筛选">
            <Tab id="due">待复习 {projection.dueCardIds.length}</Tab>
            <Tab id="all">全部 {bankCards.length}</Tab>
          </TabList>
        </Tabs>
        <Select
          aria-label="分类筛选"
          className="w-48"
          selectedKey={category || "all"}
          onSelectionChange={(key) => {
            setCategory(String(key) === "all" ? "" : String(key));
            setIndex(0);
            setRevealed(false);
          }}
        >
          <SelectItem id="all">全部分类</SelectItem>
          {categories.map((item) => (
            <SelectItem id={item} key={item}>
              {item}
            </SelectItem>
          ))}
        </Select>
        <p className="ms-auto text-caption-1-medium text-text-tertiary tabular">
          第 {safeIndex + 1} / {cards.length} 张
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <Panel className="flex min-h-[340px] flex-col p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <Chip color="soft" variant="caption">
              {card.category}
            </Chip>
            <span className="text-caption-1-medium text-text-tertiary tabular">
              {cardState?.reps ?? 0} 次复习
            </span>
          </div>
          <h1 className="mt-6 text-title-1-semibold leading-tight text-text-primary">{card.title}</h1>
          <p className="mt-3 text-body-regular text-text-secondary">{card.prompt}</p>

          {!revealed ? (
            <div className="mt-6 flex flex-1 flex-col justify-end">
              <div className="rounded-2xl bg-background-secondary-default p-4">
                <p className="text-caption-1-medium text-text-tertiary">先在心里回答，再展开核对（按空格键翻面）。</p>
              </div>
              <Button className="mt-4" onClick={() => setRevealed(true)}>
                显示答案
              </Button>
            </div>
          ) : (
            <div className="mt-6 flex flex-1 flex-col">
              <div className="rounded-2xl border border-border-accent-subtle bg-background-accent-subtle p-4">
                <p className="text-body-semibold text-text-primary">{card.summary}</p>
                <ul className="mt-3 flex list-disc flex-col gap-1.5 ps-5 text-body-2-regular text-text-secondary">
                  {card.facts.map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                </ul>
              </div>
              <div className="mt-3 rounded-2xl bg-status-rose-background p-3 text-body-2-regular text-status-rose-text">
                易错点：{card.misconception}
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {RATING_OPTIONS.map((option) => {
                  const preview = formatIntervalPreview(srsNext(cardState, option.rating).intervalDays);
                  return (
                    <div key={option.rating} className="flex flex-col items-center gap-1">
                      <Button
                        className="w-full"
                        size="small"
                        variant={option.variant}
                        onClick={() => rate(option.rating)}
                      >
                        {option.label}
                      </Button>
                      <span className="text-caption-2-medium text-text-tertiary tabular">
                        {preview}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-separator-border pt-4">
            <Button
              size="small"
              variant="secondary"
              leadingIcon={RiArrowLeftLine}
              isDisabled={safeIndex <= 0}
              onClick={goPrev}
            >
              上一张
            </Button>
            <span className="text-caption-1-medium text-text-tertiary tabular">
              {safeIndex + 1} / {cards.length}
              {safeIndex >= cards.length - 1 ? " · 已是末张" : ""}
            </span>
            <Button
              size="small"
              variant="secondary"
              trailingIcon={RiArrowRightLine}
              isDisabled={safeIndex >= cards.length - 1}
              onClick={goNext}
            >
              下一张
            </Button>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel className="p-5">
            <SectionHeading title="关联题目" description={`${linked.length} 道官方题直接支持这张卡`} />
            <div className="flex flex-col gap-3">
              {linked.map((question) => (
                <div key={question.questionId} className="rounded-xl bg-background-secondary-default p-3">
                  <p className="text-body-2-medium text-text-primary">{question.stem}</p>
                  {revealed ? (
                    <p className="mt-1.5 text-caption-1-medium text-text-secondary">
                      官方答案：<span className="text-text-primary">{formatOfficialAnswer(question)}</span>
                    </p>
                  ) : (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-background-tertiary-default px-2.5 py-1 text-caption-1-medium text-text-tertiary select-none">
                      <RiEyeOffLine className="size-3.5 shrink-0" aria-hidden />
                      翻开卡片后显示答案
                    </p>
                  )}
                  <p className="mt-1 text-caption-2-medium text-text-tertiary">{question.sourceTitle}</p>
                </div>
              ))}
            </div>
          </Panel>
          <Panel className="p-5">
            <SectionHeading title="复习状态" />
            <div className="grid grid-cols-2 gap-3 text-body-2-regular">
              <div className="rounded-xl bg-background-secondary-default p-3">
                <p className="text-caption-1-medium text-text-tertiary">下次到期</p>
                <p className="mt-1 text-body-2-semibold text-text-primary">
                  {cardState ? new Date(cardState.dueAt).toLocaleDateString("zh-CN") : "现在"}
                </p>
              </div>
              <div className="rounded-xl bg-background-secondary-default p-3">
                <p className="text-caption-1-medium text-text-tertiary">易度</p>
                <p className="mt-1 text-body-2-semibold text-text-primary tabular">
                  {cardState?.ease.toFixed(2) ?? "2.50"}
                </p>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
