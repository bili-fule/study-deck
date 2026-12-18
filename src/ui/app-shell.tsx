import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  RiArrowDownSLine,
  RiArticleLine,
  RiBarChartBoxLine,
  RiBookOpenLine,
  RiCheckLine,
  RiCloseLine,
  RiCloudLine,
  RiCloudOffLine,
  RiDashboardLine,
  RiErrorWarningLine,
  RiInformationLine,
  RiLightbulbFlashLine,
  RiLoginBoxLine,
  RiMenuLine,
  RiPlayCircleLine,
  RiSettings4Line,
  RiShieldCheckLine,
  RiStarLine,
  RiTimerLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Counter } from "@/components/base/badges/counter";
import { Drawer, DrawerBody, DrawerHeader } from "@/components/base/drawer/drawer";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { ScrollFade, useScrollFade } from "@/components/foundations/scroll-fade/scroll-fade";
import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { toast } from "@/components/base/toast/toast";
import { banks, cardsForBank } from "@/lib/bank";
import { useStore } from "@/store/app-store";
import { isFocusRoute, navigate, routePath } from "@/lib/router";
import { percent } from "@/lib/scoring";
import { AboutModal } from "@/ui/about-modal";
import { cx } from "@/utils/cx";

const INAPP_DISMISS_KEY = "studydeck:inapp-warn-dismissed";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: typeof RiDashboardLine;
  badge?: number;
  adminOnly?: boolean;
}

function isInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /MicroMessenger|QQ\//i.test(navigator.userAgent);
}

function readInAppDismiss(): { at: number; count: number } | null {
  try {
    const raw = localStorage.getItem(INAPP_DISMISS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; count?: unknown };
    if (typeof parsed.at === "number" && typeof parsed.count === "number") {
      return { at: parsed.at, count: parsed.count };
    }
    return null;
  } catch {
    return null;
  }
}

function isNavActive(current: string, href: string): boolean {
  if (href === "/") return current === "/";
  if (href === "/practice") return current === "/practice" || current === "/session";
  if (href === "/mock") {
    return current === "/mock" || current === "/exam" || current === "/result" || current.startsWith("/result/");
  }
  if (href === "/mistakes") return current === "/mistakes" || current === "/review";
  return current === href || current.startsWith(`${href}/`);
}

function isMobileTabActive(current: string, href: string): boolean {
  if (href === "/mistakes") {
    return current === "/mistakes" || current === "/favorites" || current === "/review";
  }
  return isNavActive(current, href);
}

export function AppShell({ route, children }: { route: string; children: ReactNode }) {
  const { state, session, projection, auth, sync, actions, activeBank } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [pendingBankId, setPendingBankId] = useState<string | null>(null);
  const [inAppDismiss, setInAppDismiss] = useState<{ at: number; count: number } | null>(() => readInAppDismiss());

  const current = routePath(route);
  const focusMode = isFocusRoute(current);
  const cloudActive = current === "/cloud" || current === "/auth";
  const fade = useScrollFade();
  const wrongCount = projection.wrongQuestionIds.length;
  const dueCount = projection.dueCardIds.length;
  const hasBankCards = useMemo(() => cardsForBank(activeBank.bankId).length > 0, [activeBank.bankId]);
  const hasCram = activeBank.bankId === "bank_chaoxing_military_theory";

  const { attemptedByBank, totalAttemptEvents } = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    let attempts = 0;
    for (const event of state.events) {
      if (event.type !== "attempt.record") continue;
      attempts += 1;
      const bankId = event.payload.bankId;
      let set = sets.get(bankId);
      if (!set) {
        set = new Set<string>();
        sets.set(bankId, set);
      }
      set.add(event.payload.questionId);
    }
    const counts = new Map<string, number>();
    for (const [bankId, set] of sets) counts.set(bankId, set.size);
    return { attemptedByBank: counts, totalAttemptEvents: attempts };
  }, [state.events]);

  const showInAppBanner = useMemo(() => {
    if (!isInAppBrowser() || auth.user || totalAttemptEvents < 30) return false;
    if (!inAppDismiss) return true;
    const withinWindow = Date.now() - inAppDismiss.at < SEVEN_DAYS_MS;
    const underDelta = totalAttemptEvents - inAppDismiss.count < 50;
    return !(withinWindow && underDelta);
  }, [auth.user, inAppDismiss, totalAttemptEvents]);

  useEffect(() => {
    const onOpenAbout = () => {
      setMobileOpen(false);
      setAboutOpen(true);
    };
    const onOpenBankPicker = () => {
      setMobileOpen(false);
      setBankPickerOpen(true);
    };
    window.addEventListener("studydeck:open-about", onOpenAbout);
    window.addEventListener("studydeck:open-bank-picker", onOpenBankPicker);
    return () => {
      window.removeEventListener("studydeck:open-about", onOpenAbout);
      window.removeEventListener("studydeck:open-bank-picker", onOpenBankPicker);
    };
  }, []);

  useEffect(() => {
    const syncThemeColor = () => {
      const isDark = document.documentElement.classList.contains("dark");
      const color = isDark ? "#121212" : "#f7f7f7";
      document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
        el.setAttribute("content", color);
      });
    };
    syncThemeColor();
    const observer = new MutationObserver(syncThemeColor);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const activeSession = session ?? state.activeSession;
  const hasActiveMock = Boolean(
    activeSession &&
      (activeSession.mode === "mock" || activeSession.kind === "mock") &&
      activeSession.status === "active",
  );
  const pendingBank = pendingBankId ? banks.find((bank) => bank.bankId === pendingBankId) ?? null : null;

  function dismissInAppBanner() {
    const record = { at: Date.now(), count: totalAttemptEvents };
    setInAppDismiss(record);
    try {
      localStorage.setItem(INAPP_DISMISS_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage write errors in private/restricted webviews.
    }
  }

  function handleSelectBank(nextBankId: string) {
    setBankPickerOpen(false);
    if (!nextBankId || nextBankId === activeBank.bankId) {
      setMobileOpen(false);
      return;
    }
    if (hasActiveMock) {
      setPendingBankId(nextBankId);
      setMobileOpen(false);
      return;
    }
    actions.selectBank(nextBankId);
    setMobileOpen(false);
    if (current === "/session") navigate("/practice");
  }

  function continueExam() {
    setPendingBankId(null);
    if (current !== "/exam") navigate("/exam");
  }

  function submitAndSwitchBank() {
    if (!pendingBankId) return;
    actions.submitMock();
    actions.selectBank(pendingBankId);
    setPendingBankId(null);
    toast.success("已交卷并切换题库");
    if (current === "/exam") navigate("/mock");
  }

  function abandonAndSwitchBank() {
    if (!pendingBankId) return;
    actions.abandonSession();
    actions.selectBank(pendingBankId);
    setPendingBankId(null);
    toast.info("已放弃当前模考并切换题库");
    if (current === "/exam") navigate("/mock");
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await actions.logout();
      setMobileOpen(false);
      navigate("/");
      toast.success("已退出登录");
    } catch (error) {
      toast.error("退出登录失败", {
        description: error instanceof Error ? error.message : "请检查网络后重试。",
      });
    } finally {
      setLoggingOut(false);
    }
  }

  const primary: NavItem[] = [
    { key: "dashboard", label: "学习概览", href: "/", icon: RiDashboardLine },
    { key: "practice", label: "开始练习", href: "/practice", icon: RiPlayCircleLine },
    { key: "mock", label: "模拟考试", href: "/mock", icon: RiTimerLine },
    { key: "bank", label: "题库浏览", href: "/bank", icon: RiBookOpenLine },
    ...(hasBankCards ? [{ key: "cards", label: "知识卡", href: "/cards", icon: RiLightbulbFlashLine, badge: dueCount }] : []),
    ...(hasCram ? [{ key: "cram", label: "考前速记", href: "/cram", icon: RiArticleLine }] : []),
  ];
  const review: NavItem[] = [
    { key: "mistakes", label: "错题本", href: "/mistakes", icon: RiErrorWarningLine, badge: wrongCount },
    { key: "favorites", label: "收藏夹", href: "/favorites", icon: RiStarLine, badge: projection.favoriteQuestionIds.length },
    { key: "progress", label: "学习进度", href: "/progress", icon: RiBarChartBoxLine },
  ];
  const system: NavItem[] = [
    { key: "settings", label: "设置与数据", href: "/settings", icon: RiSettings4Line },
    ...(auth.user?.role === "admin"
      ? [{ key: "admin", label: "管理后台", href: "/admin", icon: RiShieldCheckLine, adminOnly: true }]
      : []),
  ];

  const groups = [
    { title: "学习", items: primary },
    { title: "复习", items: review },
    { title: "系统", items: system },
  ];

  const mobileTabs = [
    { key: "dashboard", label: "概览", href: "/", icon: RiDashboardLine },
    { key: "practice", label: "练习", href: "/practice", icon: RiPlayCircleLine },
    { key: "mock", label: "模考", href: "/mock", icon: RiTimerLine },
    { key: "mistakes", label: "错题", href: "/mistakes", icon: RiErrorWarningLine, badge: wrongCount },
  ];

  const activeCoverage = percent(projection.attempted, activeBank.collected);

  const bankSwitcher = (
    <div className="mt-3">
      <p className="mb-1.5 px-1 text-caption-2-semibold text-text-tertiary">当前题库</p>
      <button
        type="button"
        onClick={() => {
          setMobileOpen(false);
          setBankPickerOpen(true);
        }}
        className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-primary-default px-3 py-2.5 text-start shadow-xs transition-colors hover:border-border-button-hover hover:bg-background-primary-hover"
        aria-label={`切换题库，当前为${activeBank.shortTitle}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-2-semibold text-text-primary">{activeBank.shortTitle}</span>
          <span className="mt-0.5 block truncate text-caption-2-medium text-text-tertiary tabular">
            {activeBank.collected} 题 · 已刷 {activeCoverage}%
          </span>
        </span>
        <RiArrowDownSLine
          className="size-4.5 shrink-0 text-text-tertiary transition-colors group-hover:text-text-primary"
          aria-hidden
        />
      </button>
    </div>
  );

  const nav = (
    <nav className="flex flex-col gap-5" aria-label="主导航">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="mb-1.5 px-2 text-caption-2-semibold text-text-tertiary">{group.title}</p>
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isNavActive(current, item.href);
              const Icon = item.icon;
              return (
                <a
                  key={item.key}
                  href={`#${item.href}`}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors",
                    active
                      ? "bg-accent-600 text-white shadow-xs"
                      : "text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className={cx("size-5 shrink-0", active ? "text-white" : "text-foreground-icon-secondary")} aria-hidden />
                    <span className="truncate text-body-2-medium">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <Counter color={active ? "primary" : "neutral"} className={active ? "bg-white/20 text-white" : undefined}>
                      {item.badge > 99 ? "99+" : item.badge}
                    </Counter>
                  ) : null}
                </a>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const syncLabel =
    sync.status === "syncing"
      ? "同步中…"
      : sync.status === "error"
        ? "云端暂不可用"
        : sync.status === "offline"
          ? "离线"
          : `已同步${sync.pending ? ` · ${sync.pending} 条` : ""}`;

  const renderFooter = (showThemeToggle: boolean) => {
    const userInfo = (
      <>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-background-accent-subtle text-body-2-semibold text-text-accent">
          {(auth.user?.username ?? "本").slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-2-semibold text-text-primary">
            {auth.user?.username ?? "本机学习模式"}
          </p>
          <p className="flex items-center gap-1 truncate text-caption-2-medium text-text-tertiary">
            {auth.user ? (
              <>
                <RiCloudLine className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{syncLabel}</span>
              </>
            ) : (
              <>
                <RiCloudOffLine className="size-3 shrink-0" aria-hidden />
                <span className="truncate">无需登录 · 本机保存</span>
              </>
            )}
          </p>
        </div>
      </>
    );

    return (
      <div className="mt-3 flex flex-col gap-2 border-t border-separator-border pt-3">
        {auth.user ? (
          <a
            href="#/cloud"
            onClick={() => setMobileOpen(false)}
            aria-current={cloudActive ? "page" : undefined}
            className={cx(
              "flex items-center gap-2 rounded-2xl border p-2.5 transition-colors",
              cloudActive
                ? "border-accent-500/40 bg-background-primary-hover"
                : "border-transparent bg-background-primary-default hover:bg-background-primary-hover",
            )}
          >
            {userInfo}
          </a>
        ) : (
          <div className="flex items-center gap-2 rounded-2xl bg-background-primary-default p-2.5">
            {userInfo}
          </div>
        )}
        <div className={cx("flex items-center gap-2", showThemeToggle ? "justify-between" : "justify-end")}>
          {showThemeToggle ? <ThemeToggle appearance="segmented" size="small" /> : null}
          {auth.user ? (
            <Button
              size="xs"
              variant="ghost"
              isDisabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              {loggingOut ? "退出中…" : "退出"}
            </Button>
          ) : (
            <Button
              size="xs"
              variant="secondary"
              leadingIcon={RiLoginBoxLine}
              onClick={() => {
                setMobileOpen(false);
                navigate("/cloud");
              }}
            >
              登录同步
            </Button>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setAboutOpen(true);
            }}
            className="cursor-pointer text-xs text-text-tertiary transition-colors hover:text-text-secondary"
          >
            26级 FULIE 制作 · 关于
          </button>
        </div>
      </div>
    );
  };

  const inAppBanner = showInAppBanner ? (
    <div
      role="status"
      className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-status-orange-text/25 bg-status-orange-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2 text-caption-1-medium leading-relaxed text-text-secondary sm:items-center">
        <RiInformationLine className="mt-0.5 size-4 shrink-0 text-status-orange-text sm:mt-0" aria-hidden />
        <span>
          你在微信/QQ 内刷了 {totalAttemptEvents} 题，清理缓存可能导致记录丢失。建议右上角用浏览器打开，或开启云同步。
        </span>
      </p>
      <div className="flex shrink-0 items-center justify-end gap-1.5">
        <Button size="xs" variant="secondary" onClick={() => navigate("/cloud")}>
          开启云同步
        </Button>
        <button
          type="button"
          onClick={dismissInAppBanner}
          aria-label="关闭提醒"
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-text-tertiary transition-colors hover:bg-background-primary-hover hover:text-text-primary"
        >
          <RiCloseLine className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  ) : null;

  const sharedModals = (
    <>
      <AboutModal isOpen={aboutOpen} onOpenChange={setAboutOpen} />
      <BankPickerModal
        isOpen={bankPickerOpen}
        onOpenChange={setBankPickerOpen}
        activeBankId={activeBank.bankId}
        attemptedByBank={attemptedByBank}
        onSelect={handleSelectBank}
      />
      <Modal isOpen={pendingBankId !== null} onOpenChange={(open) => { if (!open) setPendingBankId(null); }} size="sm">
        <ModalHeader
          title="当前有进行中的模拟考试"
          description={`「${activeBank.shortTitle}」的模拟考试尚未交卷${pendingBank ? `，切换到「${pendingBank.shortTitle}」前请先处理当前考试` : ""}。`}
        />
        <ModalBody>
          <p className="text-body-2-regular text-text-secondary">
            选择「交卷并切换」会按当前已答内容批改并保存成绩；选择「放弃并切换」会清除本次未交卷记录。
          </p>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={abandonAndSwitchBank}>
            放弃并切换
          </Button>
          <Button variant="secondary" onClick={continueExam}>
            继续考试
          </Button>
          <Button onClick={submitAndSwitchBank}>
            交卷并切换
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );

  if (focusMode) {
    return (
      <div className="min-h-dvh">
        <main id="main-content" className="mx-auto w-full max-w-[1280px] px-4 pb-12 pt-4 sm:px-6 lg:px-10 lg:pt-6">
          {children}
        </main>
        {sharedModals}
      </div>
    );
  }

  return (
    <div className="min-h-dvh overflow-x-clip">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-[284px] p-4 lg:block">
        <div className="flex h-full flex-col rounded-3xl border border-border-button-white bg-background-secondary-default p-3 shadow-sidebar">
          <Brand />
          {bankSwitcher}
          <div className="relative mt-4 flex min-h-0 flex-1 flex-col">
            <div onScroll={fade.onScroll} className="min-h-0 flex-1 overflow-y-auto pe-1">
              {nav}
            </div>
            <ScrollFade progress={fade.progress} surfaceClassName="from-background-secondary-default" />
          </div>
          {renderFooter(true)}
        </div>
      </aside>

      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-separator-border bg-background-full/90 px-3 backdrop-blur-md lg:hidden">
        <button
          type="button"
          aria-label="打开导航"
          onClick={() => setMobileOpen(true)}
          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-background-secondary-default text-foreground-icon-primary"
        >
          <RiMenuLine className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => setBankPickerOpen(true)}
          className="flex min-w-0 max-w-[60vw] cursor-pointer items-center gap-1.5 rounded-full border border-border-button-default bg-background-secondary-default px-3 py-1.5 text-body-2-semibold text-text-primary transition-colors hover:border-border-button-hover hover:bg-background-secondary-hover"
          aria-label={`切换题库，当前为${activeBank.shortTitle}`}
        >
          <span className="truncate">{activeBank.shortTitle}</span>
          <RiArrowDownSLine className="size-4 shrink-0 text-text-tertiary" aria-hidden />
        </button>
        <div className="shrink-0">
          <ThemeToggle appearance="segmented" size="small" />
        </div>
      </header>

      <Drawer isOpen={mobileOpen} onOpenChange={setMobileOpen} placement="start" size="sm" aria-label="站点导航">
        <DrawerHeader title="砺知 StudyDeck" description="刷题 · 复习 · 记录" />
        <DrawerBody className="p-4">
          {bankSwitcher}
          <div className="mt-4">{nav}</div>
          {renderFooter(false)}
        </DrawerBody>
      </Drawer>

      <main id="main-content" className="min-w-0 lg:ps-[284px]">
        <div className="mx-auto w-full min-w-0 max-w-[1280px] px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-20 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          {inAppBanner}
          {children}
        </div>
      </main>

      <nav
        aria-label="底部导航"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-separator-border bg-background-full/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className="grid h-14 grid-cols-4">
          {mobileTabs.map((tab) => {
            const active = isMobileTabActive(current, tab.href);
            const Icon = tab.icon;
            return (
              <a
                key={tab.key}
                href={`#${tab.href}`}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
                  active ? "text-text-accent" : "text-text-tertiary hover:text-text-primary",
                )}
              >
                <span className="relative flex items-center justify-center">
                  <Icon className="size-5" aria-hidden />
                  {tab.badge ? (
                    <span className="absolute -end-2.5 -top-1 min-w-4 rounded-full bg-status-rose-text px-1 text-center text-[10px] font-semibold leading-4 text-white tabular">
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  ) : null}
                </span>
                <span>{tab.label}</span>
              </a>
            );
          })}
        </div>
      </nav>

      {sharedModals}
    </div>
  );
}

function BankPickerModal({
  isOpen,
  onOpenChange,
  activeBankId,
  attemptedByBank,
  onSelect,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  activeBankId: string;
  attemptedByBank: Map<string, number>;
  onSelect: (bankId: string) => void;
}) {
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="md">
      <ModalHeader title="选择题库" description={`共 ${banks.length} 个题库，各库练习进度与会话独立保存。`} />
      <ModalBody>
        <div className="flex flex-col gap-2.5">
          {banks.map((bank) => {
            const attempted = attemptedByBank.get(bank.bankId) ?? 0;
            const pct = percent(attempted, bank.collected);
            const selected = bank.bankId === activeBankId;
            return (
              <button
                key={bank.bankId}
                type="button"
                onClick={() => onSelect(bank.bankId)}
                className={cx(
                  "flex w-full cursor-pointer flex-col gap-2.5 rounded-2xl border p-4 text-start transition-colors",
                  selected
                    ? "border-accent-500 bg-background-accent-subtle"
                    : "border-border-button-default bg-background-secondary-default hover:border-border-button-hover hover:bg-background-primary-hover",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-body-semibold text-text-primary">{bank.title}</p>
                    <p className="mt-0.5 text-caption-1-medium text-text-tertiary tabular">
                      共 {bank.collected} 题 · {attempted > 0 ? `已刷 ${attempted} 题 (${pct}%)` : "未开始"}
                    </p>
                  </div>
                  {selected ? (
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-600 text-white">
                      <RiCheckLine className="size-3.5" aria-hidden />
                    </span>
                  ) : null}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                  <div
                    className={cx("h-full rounded-full transition-[width] duration-300", selected ? "bg-accent-600" : "bg-accent-500/75")}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              window.dispatchEvent(new CustomEvent("studydeck:open-about"));
            }}
            className="cursor-pointer text-xs text-text-tertiary transition-colors hover:text-text-secondary"
          >
            找不到想刷的题库？反馈给我
          </button>
        </div>
      </ModalBody>
    </Modal>
  );
}

function Brand() {
  return (
    <a href="#/" className="flex items-center gap-2.5 px-1 py-1">
      <BrandMark />
      <span className="min-w-0">
        <span className="block text-title-3-semibold leading-tight text-text-primary">砺知</span>
        <span className="block text-caption-2-medium uppercase tracking-[0.16em] text-text-tertiary">
          StudyDeck
        </span>
      </span>
    </a>
  );
}

function BrandMark() {
  return (
    <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-linear-to-br from-accent-500 to-accent-700 text-body-medium font-semibold text-white shadow-sm">
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.4),transparent_55%)]" />
      <span className="relative">砺</span>
    </span>
  );
}

export function MobileCloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-foreground-icon-secondary hover:bg-background-secondary-hover"
      aria-label="关闭"
    >
      <RiCloseLine className="size-4" aria-hidden />
    </button>
  );
}
