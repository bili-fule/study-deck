import { useEffect, useMemo, useRef, useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowLeftLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckDoubleLine,
  RiCheckboxCircleLine,
  RiErrorWarningLine,
  RiFlagFill,
  RiFlagLine,
  RiLayoutGridLine,
  RiPlayCircleLine,
  RiRefreshLine,
  RiShareForwardLine,
  RiStarFill,
  RiStarLine,
  RiTimerLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Drawer, DrawerBody, DrawerHeader } from "@/components/base/drawer/drawer";
import { Radio, RadioGroup } from "@/components/base/radio/radio";
import { Input } from "@/components/base/input/input";
import { Chip } from "@/components/base/badges/chip";
import { Tabs, TabList, Tab, TabPanel } from "@/components/base/tabs/tabs";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { useStore } from "@/store/app-store";
import { getBank, getQuestion } from "@/lib/bank";
import { formatOfficialAnswer, getSmartExplanation, isCodeQuestion } from "@/lib/format";
import { projectEvents } from "@/lib/projection";
import { navigate, routeQuery, useRoute } from "@/lib/router";
import { formatClock, formatDuration, percent } from "@/lib/scoring";
import { summarizeSession } from "@/lib/session";
import { useKeyboardShortcuts } from "@/lib/shortcuts";
import type { BankQuestion } from "@/lib/types";
import { EmptyState, Panel, PageHeader, SectionHeading } from "@/ui/common";
import { cx } from "@/utils/cx";

const SHARE_TEXT = "分享一个考前刷题网站，打开就能刷：https://st.xmfu.cn（26级 FULIE 制作）";
const OPTION_LETTERS = ["a", "b", "c", "d", "e", "f"] as const;

function openAboutModal() {
  window.dispatchEvent(new CustomEvent("studydeck:open-about"));
}

function blurActiveElement() {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function findJudgmentOption(question: BankQuestion, truthy: boolean): string | undefined {
  const matched = question.options.find((option) => {
    const normalized = option.text.trim().toLowerCase();
    return truthy
      ? normalized.includes("对") || normalized.includes("正确") || normalized === "t" || normalized === "true"
      : normalized.includes("错") || normalized.includes("错误") || normalized === "f" || normalized === "false";
  });
  return matched?.id ?? question.options[truthy ? 0 : 1]?.id;
}

function formatSelectedAnswer(question: BankQuestion, selected: readonly string[]): string {
  if (selected.length === 0) return "未作答";
  const parts = selected
    .map((id) => question.options.find((option) => option.id === id))
    .filter((option): option is NonNullable<typeof option> => Boolean(option))
    .map((option) => `${option.label}. ${option.text}`);
  return parts.length > 0 ? parts.join(" / ") : "已作答（选项已更新）";
}

export function MockSetupPage() {
  const { state, session, actions, activeBank } = useStore();
  const [count, setCount] = useState(String(Math.min(state.settings.defaultMockCount, Math.max(1, activeBank.collected))));
  const [minutes, setMinutes] = useState(String(state.settings.defaultMockMinutes));
  const [seed, setSeed] = useState("");
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const total = activeBank.collected;
  const parsedCount = Math.max(1, Math.min(Math.max(1, total), Number(count) || 1));
  const parsedMinutes = Math.max(1, Math.min(300, Number(minutes) || 1));
  const hasActiveSession = Boolean(session && session.status === "active" && session.bankId === activeBank.bankId);

  useEffect(() => {
    const maxCount = Math.max(1, activeBank.collected);
    setCount((prev) => {
      const numeric = Number(prev);
      if (!Number.isFinite(numeric) || numeric < 1) {
        return String(Math.min(state.settings.defaultMockCount, maxCount));
      }
      return String(Math.min(numeric, maxCount));
    });
  }, [activeBank.bankId, activeBank.collected, state.settings.defaultMockCount]);

  useEffect(() => {
    setMinutes(String(state.settings.defaultMockMinutes));
  }, [state.settings.defaultMockMinutes]);

  function launchMock() {
    const created = actions.startSession({
      kind: "mock",
      mode: "mock",
      bankId: activeBank.bankId,
      count: parsedCount,
      durationMinutes: parsedMinutes,
      seed,
      title: "模拟考试",
    });
    if (!created) {
      toast.error("无法创建模拟考试", { description: "题库为空。" });
      return;
    }
    setConfirmOverwriteOpen(false);
    navigate("/exam");
  }

  function start() {
    if (total <= 0) {
      toast.error("无法创建模拟考试", { description: "题库为空。" });
      return;
    }
    if (hasActiveSession) {
      setConfirmOverwriteOpen(true);
      return;
    }
    launchMock();
  }

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Mock exam"
        title="模拟考试"
        description="配额与时间可自定义。交卷前不显示对错；截止时间会写入本机，刷新页面也会继续计时。"
        actions={
          session?.status === "active" ? (
            <Button variant="secondary" leadingIcon={RiPlayCircleLine} onClick={() => navigate(session.kind === "mock" ? "/exam" : "/session")}>
              继续进行中的{session.kind === "mock" ? "考试" : "练习"}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <Panel className="p-5 sm:p-6">
          <SectionHeading
            title="考试参数"
            description={`题库共 ${total} 题，默认 ${state.settings.defaultMockCount} 题 / ${state.settings.defaultMockMinutes} 分钟。`}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="题目数量"
              type="number"
              value={count}
              onChange={(value) => setCount(value)}
              hint={`1 – ${total}`}
            />
            <Input
              label="考试时长（分钟）"
              type="number"
              value={minutes}
              onChange={(value) => setMinutes(value)}
              hint="1 – 300 分钟"
            />
          </div>
          <div className="mt-4">
            <Input
              label="随机种子（可选）"
              value={seed}
              onChange={(value) => setSeed(value)}
              placeholder="留空自动生成"
              hint="可复现同一套试卷顺序，不是安全令牌。"
            />
          </div>
          <div className="mt-5 rounded-2xl bg-background-secondary-default p-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-caption-1-medium text-text-tertiary">本次考试</p>
                <p className="mt-1 text-title-2-semibold text-text-primary">
                  {parsedCount} 题 · {parsedMinutes} 分钟
                </p>
              </div>
              <Chip color="orange" variant="caption">
                统一交卷后批改
              </Chip>
            </div>
          </div>
          <Button className="mt-5" size="medium" leadingIcon={RiPlayCircleLine} onClick={start}>
            开始模拟考试
          </Button>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <SectionHeading title="考试规则" description="与本地练习共享同一套题库与稳定选项编号。" />
          <ol className="flex list-decimal flex-col gap-2.5 ps-5 text-body-2-regular text-text-secondary">
            <li>作答期间不显示正确答案，也不写入练习正误统计。</li>
            <li>截止时间保存在本机；刷新或重新打开会继续倒计时，到期自动交卷。</li>
            <li>交卷后只针对已作答题目写入考试历史与正误记录；未作答题目不会虚增作答分母。</li>
            <li>云端只接收实际作答记录与整场考试成绩，本地模式完全可用。</li>
          </ol>
          <div className="mt-5 rounded-2xl border border-border-button-default p-4">
            <p className="flex items-center gap-2 text-body-2-semibold text-text-primary">
              <RiTimerLine className="size-4 text-accent-600" aria-hidden />
              当前本机默认
            </p>
            <p className="mt-1 text-caption-1-medium text-text-tertiary">
              {state.settings.defaultMockCount} 题 / {state.settings.defaultMockMinutes} 分钟，可在设置中修改。
            </p>
          </div>
        </Panel>
      </div>

      <Modal isOpen={confirmOverwriteOpen} onOpenChange={setConfirmOverwriteOpen} size="sm">
        <ModalHeader
          title={`覆盖进行中的${session?.kind === "mock" ? "模拟考试" : "练习"}？`}
          description={`当前题库已有未完成的「${session?.title ?? "会话"}」（第 ${(session?.currentIndex ?? 0) + 1} / ${session?.questionIds.length ?? 0} 题）。开始新模考会覆盖当前进度。`}
        />
        <ModalBody>
          <p className="text-body-2-regular text-text-secondary">
            {session?.kind === "mock"
              ? "未交卷的模拟考试记录不会被保存，如需保留请先取消并继续原考试。"
              : "已作答并提交的题目统计不会丢失，但当前题单进度将被替换。"}
          </p>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setConfirmOverwriteOpen(false)}>
            取消
          </Button>
          <Button onClick={launchMock}>覆盖并开始</Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}

export function MockSessionPage() {
  const { session, actions, activeBank } = useStore();
  const [now, setNow] = useState(() => Date.now());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const submitting = useRef(false);

  const isActiveMock = Boolean(session && session.kind === "mock" && session.status === "active");
  const question = isActiveMock && session ? getQuestion(session.questionIds[session.currentIndex]) : undefined;
  const selected = isActiveMock && session && question ? (session.answers[question.questionId] ?? []) : [];

  function selectOption(optionId: string) {
    if (!question || !isActiveMock) return;
    if (question.type === "multiple") {
      const next = selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId];
      actions.setSessionAnswer(question.questionId, next);
    } else {
      actions.setSessionAnswer(question.questionId, [optionId]);
    }
  }

  function selectOptionByIndex(optionIndex: number) {
    if (!question) return;
    const target = question.options[optionIndex];
    if (target) selectOption(target.id);
  }

  const shortcutHandlers: Record<string, () => void> = {
    escape: () => {
      if (confirmOpen) {
        setConfirmOpen(false);
        return;
      }
      if (sheetOpen) {
        setSheetOpen(false);
      }
    },
    g: () => {
      if (confirmOpen) return;
      blurActiveElement();
      setSheetOpen((prev) => !prev);
    },
    arrowleft: () => {
      if (confirmOpen || sheetOpen || !session || session.currentIndex <= 0) return;
      actions.moveQuestion(session.currentIndex - 1);
    },
    arrowright: () => {
      if (confirmOpen || sheetOpen || !session || session.currentIndex >= session.questionIds.length - 1) return;
      actions.moveQuestion(session.currentIndex + 1);
    },
    t: () => {
      if (confirmOpen || sheetOpen || !question || question.type !== "judgment") return;
      const optionId = findJudgmentOption(question, true);
      if (optionId) selectOption(optionId);
    },
    y: () => {
      if (confirmOpen || sheetOpen || !question || question.type !== "judgment") return;
      const optionId = findJudgmentOption(question, true);
      if (optionId) selectOption(optionId);
    },
    n: () => {
      if (confirmOpen || sheetOpen || !question || question.type !== "judgment") return;
      const optionId = findJudgmentOption(question, false);
      if (optionId) selectOption(optionId);
    },
  };

  OPTION_LETTERS.forEach((letter, idx) => {
    shortcutHandlers[letter] = () => {
      if (confirmOpen || sheetOpen) return;
      selectOptionByIndex(idx);
    };
    shortcutHandlers[String(idx + 1)] = () => {
      if (confirmOpen || sheetOpen || !question) return;
      if (question.type === "judgment" && (idx === 0 || idx === 1)) {
        const optionId = findJudgmentOption(question, idx === 0);
        if (optionId) selectOption(optionId);
        return;
      }
      selectOptionByIndex(idx);
    };
  });

  useKeyboardShortcuts(shortcutHandlers, isActiveMock && Boolean(question));

  useEffect(() => {
    if (!session || session.kind !== "mock") return;
    if (session.status === "submitted") {
      navigate(`/result?examId=${encodeURIComponent(session.id)}`);
    }
  }, [session]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(() => (session ? summarizeSession(session) : null), [session]);

  useEffect(() => {
    if (!session || session.kind !== "mock" || session.status !== "active" || !session.deadlineAt) return;
    if (now < session.deadlineAt || submitting.current) return;
    submitting.current = true;
    actions.submitMock();
    toast.info("考试时间到，已自动交卷", { description: "已按当前作答内容批改。" });
    navigate(`/result?examId=${encodeURIComponent(session.id)}`);
  }, [actions, now, session]);

  if (!session || session.kind !== "mock" || !summary) {
    return (
      <Panel>
        <EmptyState icon={RiTimerLine} title="没有进行中的模拟考试" description="先配置题量与时间，再开始。" actionLabel="去配置" onAction={() => navigate("/mock")} />
      </Panel>
    );
  }

  if (session.status === "submitted") {
    return (
      <Panel>
        <EmptyState
          icon={RiCheckboxCircleLine}
          title="本场考试已交卷"
          description="查看结果与逐题复盘。"
          actionLabel="查看结果"
          onAction={() => navigate(`/result?examId=${encodeURIComponent(session.id)}`)}
        />
      </Panel>
    );
  }

  if (!question) {
    return <Panel><EmptyState icon={RiErrorWarningLine} title="题目不存在" description="请重新开始一场考试。" actionLabel="返回" onAction={() => navigate("/mock")} /></Panel>;
  }

  const remaining = session.deadlineAt ? Math.max(0, session.deadlineAt - now) : 0;
  const urgent = remaining <= 5 * 60_000;
  const examBank = getBank(session.bankId) ?? activeBank;
  const codeQuestion = isCodeQuestion(question, examBank.preserveLineBreaks);

  function submit() {
    if (submitting.current || !summary || !session) return;
    submitting.current = true;
    actions.submitMock();
    setConfirmOpen(false);
    toast.success("已交卷", { description: `作答 ${summary.answered} 题，未作答 ${summary.unanswered} 题。` });
    navigate(`/result?examId=${encodeURIComponent(session.id)}`);
  }

  const isFlagged = session.flagged.includes(question.questionId);

  const renderAnswerSheet = (onSelect?: () => void) => (
    <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 xl:grid-cols-6">
      {session.questionIds.map((id, index) => {
        const answered = (session.answers[id] ?? []).length > 0;
        return (
          <button
            key={id}
            type="button"
            onClick={() => {
              actions.moveQuestion(index);
              onSelect?.();
            }}
            className={cx(
              "relative flex aspect-square cursor-pointer items-center justify-center rounded-lg text-caption-2-semibold tabular",
              index === session.currentIndex
                ? "bg-accent-600 text-white"
                : answered
                  ? "bg-accent-100 text-accent-700"
                  : "bg-background-secondary-default text-text-secondary hover:bg-background-tertiary-default",
            )}
            aria-label={`第 ${index + 1} 题${answered ? "，已作答" : "，未作答"}`}
          >
            {index + 1}
            {session.flagged.includes(id) ? <span className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-orange-500" /> : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 pb-24 xl:pb-0">
      <div className="sticky top-0 z-20 -mx-4 -mt-4 border-b border-separator-border bg-background-full/95 px-4 pt-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-10 lg:-mt-6 lg:px-10">
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="small" variant="ghost" leadingIcon={RiArrowLeftLine} onClick={() => navigate("/mock")}>
              退出
            </Button>
            <span className="hidden truncate text-body-2-medium text-text-primary sm:inline">
              {examBank.shortTitle}
            </span>
            <span className="shrink-0 text-caption-1-medium text-text-tertiary tabular">
              {session.currentIndex + 1} / {session.questionIds.length}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div
              role="timer"
              aria-label={`剩余时间 ${formatClock(remaining)}`}
              className={cx(
                "flex items-center gap-1.5 rounded-full border px-3 py-1 text-body-2-semibold tabular",
                urgent
                  ? "border-status-rose-text/30 bg-status-rose-background text-status-rose-text"
                  : "border-border-button-default bg-background-primary-default text-text-primary",
              )}
            >
              <RiTimerLine className="size-4" aria-hidden />
              {formatClock(remaining)}
            </div>
            <Button size="small" variant="secondary" leadingIcon={RiCheckDoubleLine} onClick={() => setConfirmOpen(true)}>
              交卷
            </Button>
          </div>
        </div>
        <div className="-mx-4 h-1 overflow-hidden bg-background-tertiary-default sm:-mx-6 lg:-mx-10">
          <div className="h-full bg-accent-600 transition-[width] duration-200" style={{ width: `${((session.currentIndex + 1) / session.questionIds.length) * 100}%` }} />
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel className="p-5 sm:p-7">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Chip color="neutral" variant="caption">
              {question.type === "judgment" ? "判断题" : question.type === "multiple" ? "多选题" : "单选题"}
            </Chip>
            <span className="text-caption-1-medium text-text-tertiary">答案在交卷前不会显示</span>
          </div>
          {codeQuestion ? (
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-2xl border border-separator-border bg-background-secondary-default p-4 font-mono text-[13px] leading-relaxed text-text-primary">
              {question.stem}
            </pre>
          ) : (
            <h1 className="whitespace-pre-wrap text-title-2-semibold leading-relaxed text-text-primary sm:text-title-1-semibold">{question.stem}</h1>
          )}
          <div
            className="mt-6"
            onKeyDownCapture={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
              }
            }}
          >
            {question.type === "multiple" ? (
              <div className="flex flex-col gap-2.5">
                {question.options.map((option) => (
                  <Checkbox
                    key={option.id}
                    className={cx(
                      "w-full rounded-2xl border p-4",
                      selected.includes(option.id)
                        ? "border-accent-400 bg-accent-50"
                        : "border-border-button-default bg-background-primary-default",
                    )}
                    isSelected={selected.includes(option.id)}
                    onChange={() => selectOption(option.id)}
                  >
                    <span className="flex items-start gap-3">
                      <LetterBadge label={option.label} selected={selected.includes(option.id)} />
                      <span className={cx("whitespace-pre-wrap pt-0.5 text-text-primary", codeQuestion ? "font-mono text-[13px] leading-relaxed" : "text-body-regular")}>
                        {option.text}
                      </span>
                    </span>
                  </Checkbox>
                ))}
              </div>
            ) : (
              <RadioGroup value={selected[0] ?? ""} onChange={selectOption} aria-label="选择答案" className="flex flex-col gap-2.5">
                {question.options.map((option) => (
                  <Radio
                    key={option.id}
                    value={option.id}
                    className={cx(
                      "w-full rounded-2xl border p-4",
                      selected.includes(option.id)
                        ? "border-accent-400 bg-accent-50"
                        : "border-border-button-default bg-background-primary-default",
                    )}
                  >
                    <span className="flex items-start gap-3">
                      <LetterBadge label={option.label} selected={selected.includes(option.id)} />
                      <span className={cx("whitespace-pre-wrap pt-0.5 text-text-primary", codeQuestion ? "font-mono text-[13px] leading-relaxed" : "text-body-regular")}>
                        {option.text}
                      </span>
                    </span>
                  </Radio>
                ))}
              </RadioGroup>
            )}
          </div>
          <div className="mt-6 hidden flex-wrap items-center justify-between gap-3 xl:flex">
            <Button size="medium" variant="secondary" leadingIcon={RiArrowLeftLine} isDisabled={session.currentIndex === 0} onClick={() => actions.moveQuestion(session.currentIndex - 1)}>
              上一题
            </Button>
            <div className="flex gap-2">
              <Button size="medium" variant="secondary" onClick={() => actions.toggleFlag(question.questionId)} leadingIcon={isFlagged ? RiFlagFill : RiFlagLine}>
                {isFlagged ? "取消标记" : "标记"}
              </Button>
              <Button size="medium" trailingIcon={RiArrowRightLine} isDisabled={session.currentIndex >= session.questionIds.length - 1} onClick={() => actions.moveQuestion(session.currentIndex + 1)}>
                下一题
              </Button>
            </div>
          </div>
        </Panel>

        <Panel className="sticky top-[76px] hidden h-fit max-h-[calc(100dvh-100px)] overflow-y-auto p-4 xl:block">
          <p className="mb-3 text-caption-1-semibold uppercase tracking-[0.1em] text-text-tertiary">答题卡</p>
          {renderAnswerSheet()}
          <div className="mt-4 border-t border-separator-border pt-3 text-caption-1-medium text-text-tertiary">
            已答 {summary.answered} · 未答 {summary.unanswered}
          </div>
          <Button className="mt-3 w-full" size="small" leadingIcon={RiCheckDoubleLine} onClick={() => setConfirmOpen(true)}>
            交卷并查看结果
          </Button>
        </Panel>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-separator-border bg-background-primary-default/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md xl:hidden">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              size="small"
              variant="secondary"
              leadingIcon={RiLayoutGridLine}
              onClick={() => {
                blurActiveElement();
                setSheetOpen(true);
              }}
            >
              {summary.answered}/{summary.total}
            </Button>
            <Button
              size="small"
              variant="ghost"
              aria-label={isFlagged ? "取消标记" : "标记本题"}
              onClick={() => actions.toggleFlag(question.questionId)}
              leadingIcon={isFlagged ? RiFlagFill : RiFlagLine}
            >
              <span className="hidden sm:inline">{isFlagged ? "已标记" : "标记"}</span>
            </Button>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="small"
              variant="secondary"
              leadingIcon={RiArrowLeftLine}
              isDisabled={session.currentIndex === 0}
              onClick={() => actions.moveQuestion(session.currentIndex - 1)}
            >
              上一题
            </Button>
            <Button
              size="small"
              trailingIcon={RiArrowRightLine}
              isDisabled={session.currentIndex >= session.questionIds.length - 1}
              onClick={() => actions.moveQuestion(session.currentIndex + 1)}
            >
              下一题
            </Button>
          </div>
        </div>
      </div>

      <Drawer isOpen={sheetOpen} onOpenChange={setSheetOpen} placement="bottom" aria-label="答题卡">
        <DrawerHeader title="答题卡" description={`已答 ${summary.answered} · 未答 ${summary.unanswered} · 点击题号跳转`} />
        <DrawerBody className="p-4">
          {renderAnswerSheet(() => setSheetOpen(false))}
          <Button
            className="mt-4 w-full"
            size="small"
            leadingIcon={RiCheckDoubleLine}
            onClick={() => {
              setSheetOpen(false);
              setConfirmOpen(true);
            }}
          >
            交卷并查看结果
          </Button>
        </DrawerBody>
      </Drawer>

      <Modal isOpen={confirmOpen} onOpenChange={setConfirmOpen} size="sm">
        <ModalHeader title="确认交卷？" description="交卷后不能再修改答案；未作答题目不会生成答题记录。" />
        <ModalBody>
          <dl className="grid grid-cols-2 gap-3 py-2">
            <div className="rounded-xl bg-background-secondary-default p-3">
              <dt className="text-caption-1-medium text-text-tertiary">已作答</dt>
              <dd className="mt-1 text-title-3-semibold text-text-primary tabular">{summary.answered}</dd>
            </div>
            <div className="rounded-xl bg-background-secondary-default p-3">
              <dt className="text-caption-1-medium text-text-tertiary">未作答</dt>
              <dd className="mt-1 text-title-3-semibold text-text-primary tabular">{summary.unanswered}</dd>
            </div>
          </dl>
          <p className="text-caption-1-medium text-text-tertiary">剩余时间 {formatClock(remaining)}，交卷后立即批改。</p>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
            继续作答
          </Button>
          <Button onClick={submit}>确认交卷</Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}

export function ResultPage() {
  const { state, session, activeSession, projection, activeBank, actions } = useStore();
  const route = useRoute();
  const [filter, setFilter] = useState("all");
  const [expandedExplanations, setExpandedExplanations] = useState<Record<string, boolean>>({});

  const examId = useMemo(() => routeQuery(route).get("examId")?.trim() || "", [route]);
  const targetSession = useMemo(() => {
    if (examId && state.examHistory?.[examId]) {
      return state.examHistory[examId];
    }
    const fallback = session ?? activeSession;
    if (fallback && fallback.kind === "mock" && fallback.status === "submitted") {
      return fallback;
    }
    return null;
  }, [activeSession, examId, session, state.examHistory]);

  const targetProjection = useMemo(() => {
    if (!targetSession) return projection;
    if (targetSession.bankId === activeBank.bankId) return projection;
    return projectEvents(state.events, targetSession.bankId);
  }, [activeBank.bankId, projection, state.events, targetSession]);

  if (!targetSession || targetSession.kind !== "mock" || targetSession.status !== "submitted") {
    return (
      <Panel>
        <EmptyState
          icon={RiTimerLine}
          title={examId ? "未找到对应的考试记录" : "还没有可复盘的考试"}
          description={examId ? "该场历史试卷快照可能已被清理或不在当前设备。" : "完成一场模拟考试后，这里会显示分数与逐题解析。"}
          actionLabel="开始模拟"
          onAction={() => navigate("/mock")}
        />
      </Panel>
    );
  }

  const summary = summarizeSession(targetSession);
  const bank = getBank(targetSession.bankId);
  const duration = targetSession.submittedAt
    ? new Date(targetSession.submittedAt).getTime() - new Date(targetSession.startedAt).getTime()
    : 0;
  const paperScoreRate = percent(summary.correct, summary.total);
  const wrongIds = summary.perQuestion
    .filter((entry) => entry.answered && !entry.correct)
    .map((entry) => entry.question.questionId);
  const favoriteSet = new Set(targetProjection.favoriteQuestionIds);

  const filtered = summary.perQuestion.filter((entry) => {
    if (filter === "wrong") return entry.answered && !entry.correct;
    if (filter === "unanswered") return !entry.answered;
    return true;
  });

  function drillWrong() {
    if (wrongIds.length === 0) {
      toast.info("本场没有错题可练");
      return;
    }
    if (bank.bankId !== activeBank.bankId) {
      actions.selectBank(bank.bankId);
    }
    const created = actions.startSession({
      kind: "practice",
      mode: "mistakes",
      bankId: bank.bankId,
      questionIds: wrongIds,
      count: wrongIds.length,
      title: "本场错题重练",
    });
    if (!created) {
      toast.info("当前没有错题可练");
      return;
    }
    navigate("/session");
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(SHARE_TEXT);
      toast.success("已复制分享文案");
    } catch {
      toast.error("复制失败，请手动复制", { description: SHARE_TEXT });
    }
  }

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Result"
        title="考试复盘"
        description={`${bank.title} · 用时 ${formatDuration(duration)} · 已按官方答案完成本地批改。`}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("/mock")}>
              再考一场
            </Button>
            <Button leadingIcon={RiRefreshLine} onClick={drillWrong} isDisabled={wrongIds.length === 0}>
              一键重练本场错题（{wrongIds.length}）
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Panel className="p-5">
          <p className="text-caption-1-medium text-text-tertiary">卷面得分率</p>
          <p className="mt-1 text-display-4-semibold text-text-primary tabular">{paperScoreRate}%</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary tabular">{summary.correct} / {summary.total} 题</p>
        </Panel>
        <Panel className="p-5">
          <p className="text-caption-1-medium text-text-tertiary">作答正确率</p>
          <p className={cx("mt-1 text-display-4-semibold tabular", summary.answered > 0 ? "text-text-primary" : "text-text-tertiary")}>
            {summary.answered > 0 ? `${summary.accuracy}%` : "—"}
          </p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary tabular">
            {summary.answered > 0 ? `${summary.correct} / ${summary.answered} 已答` : "暂未作答"}
          </p>
        </Panel>
        <Panel className="p-5">
          <p className="text-caption-1-medium text-text-tertiary">答对</p>
          <p className="mt-1 text-display-4-semibold text-status-lime-text tabular">{summary.correct}</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary">已作答题目</p>
        </Panel>
        <Panel className="p-5">
          <p className="text-caption-1-medium text-text-tertiary">答错</p>
          <p className="mt-1 text-display-4-semibold text-status-rose-text tabular">{summary.wrong}</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary">已写入错题本</p>
        </Panel>
        <Panel className="p-5">
          <p className="text-caption-1-medium text-text-tertiary">未作答</p>
          <p className="mt-1 text-display-4-semibold text-text-primary tabular">{summary.unanswered}</p>
          <p className="mt-1 text-caption-1-medium text-text-tertiary">不计入答题记录</p>
        </Panel>
      </div>

      <Panel className="p-5 sm:p-6">
        <Tabs selectedKey={filter} onSelectionChange={(key) => setFilter(String(key))}>
          <TabList aria-label="复盘筛选">
            <Tab id="all">全部 {summary.total}</Tab>
            <Tab id="wrong">错题 {summary.wrong}</Tab>
            <Tab id="unanswered">未作答 {summary.unanswered}</Tab>
          </TabList>
          <TabPanel id={filter} className="mt-4">
            <div className="flex flex-col gap-3">
              {filtered.length === 0 ? (
                <p className="py-10 text-center text-body-2-regular text-text-tertiary">这个筛选下没有题目。</p>
              ) : (
                filtered.map((entry) => {
                  const questionId = entry.question.questionId;
                  const isFavorite = favoriteSet.has(questionId);
                  const explanation = getSmartExplanation(entry.question);
                  const isExpanded = Boolean(expandedExplanations[questionId]);
                  const codeQuestion = isCodeQuestion(entry.question, bank.preserveLineBreaks);
                  return (
                    <div key={questionId} className="rounded-2xl border border-border-button-default p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <Chip color={entry.correct ? "lime" : entry.answered ? "rose" : "neutral"} variant="caption">
                              {entry.correct ? "正确" : entry.answered ? "错误" : "未作答"}
                            </Chip>
                            <span className="truncate text-caption-1-medium text-text-tertiary">{entry.question.sourceTitle}</span>
                          </div>
                          {codeQuestion ? (
                            <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-separator-border bg-background-secondary-default p-3 font-mono text-[13px] leading-relaxed text-text-primary">
                              {entry.question.stem}
                            </pre>
                          ) : (
                            <p className="whitespace-pre-wrap text-body-medium text-text-primary">{entry.question.stem}</p>
                          )}
                          <div className="mt-2 space-y-1 text-caption-1-medium text-text-secondary">
                            <p>你的答案：{formatSelectedAnswer(entry.question, entry.selected)}</p>
                            <p>官方答案：{formatOfficialAnswer(entry.question)}</p>
                          </div>
                          {explanation.kind === "none" ? (
                            <p className="mt-2 text-caption-2-medium text-text-tertiary">本题暂无官方解析</p>
                          ) : explanation.kind === "duplicate" ? (
                            <div className="mt-2">
                              <button
                                type="button"
                                className="inline-flex cursor-pointer items-center gap-1 text-caption-1-medium text-text-tertiary hover:text-text-secondary"
                                onClick={() =>
                                  setExpandedExplanations((prev) => ({
                                    ...prev,
                                    [questionId]: !prev[questionId],
                                  }))
                                }
                              >
                                {isExpanded ? "收起重复解析" : "原解析与题干高度重复 · 展开查看"}
                                {isExpanded ? <RiArrowUpSLine className="size-4" aria-hidden /> : <RiArrowDownSLine className="size-4" aria-hidden />}
                              </button>
                              {isExpanded ? (
                                <p className="mt-1.5 whitespace-pre-line text-caption-1-medium text-text-secondary">
                                  <strong>官方解析：</strong>{explanation.text}
                                </p>
                              ) : null}
                            </div>
                          ) : (
                            <p className="mt-2 whitespace-pre-line text-caption-1-medium text-text-secondary">
                              <strong>官方解析：</strong>{explanation.text}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={isFavorite ? "取消收藏" : "收藏本题"}
                          aria-pressed={isFavorite}
                          onClick={() => actions.toggleFavorite(questionId)}
                          className={cx(
                            "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors",
                            isFavorite
                              ? "border-status-yellow-text/30 bg-status-yellow-background text-status-yellow-text"
                              : "border-border-button-default bg-background-primary-default text-text-tertiary hover:text-text-primary",
                          )}
                        >
                          {isFavorite ? <RiStarFill className="size-4" aria-hidden /> : <RiStarLine className="size-4" aria-hidden />}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </TabPanel>
        </Tabs>
      </Panel>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 py-2 text-center text-caption-1-medium text-text-tertiary">
        <span>祝这科稳过 🎓 · 26级 FULIE 制作</span>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          onClick={() => void copyShare()}
        >
          <RiShareForwardLine className="size-3.5" aria-hidden />
          复制分享给室友
        </button>
        <button
          type="button"
          className="cursor-pointer text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
          onClick={openAboutModal}
        >
          关于作者
        </button>
      </div>
    </div>
  );
}

function LetterBadge({ label, selected }: { label: string; selected: boolean }) {
  return (
    <span className={cx("flex size-7 shrink-0 items-center justify-center rounded-full text-caption-1-semibold", selected ? "bg-accent-600 text-white" : "bg-background-secondary-default text-text-secondary")}>
      {label}
    </span>
  );
}
