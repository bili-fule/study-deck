import { useEffect, useRef, useState } from "react";
import {
  RiCloudLine,
  RiDeleteBin6Line,
  RiDownload2Line,
  RiLoginBoxLine,
  RiLogoutBoxLine,
  RiRefreshLine,
  RiUpload2Line,
  RiUserLine,
} from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Switch } from "@/components/base/switch/switch";
import { Radio, RadioGroup } from "@/components/base/radio/radio";
import { Chip } from "@/components/base/badges/chip";
import { Divider } from "@/components/base/divider/divider";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import { useStore } from "@/store/app-store";
import { navigate } from "@/lib/router";
import { formatDateTime } from "@/lib/scoring";
import { getRawCorruptedState } from "@/lib/storage";
import { Panel, PageHeader, SectionHeading } from "@/ui/common";

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

export function SettingsPage() {
  const { state, scope, auth, sync, isOnline, storageError, actions, activeBank } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [restoreMode, setRestoreMode] = useState<"merge" | "replace">("merge");
  const [clearOpen, setClearOpen] = useState(false);
  const [pendingReplace, setPendingReplace] = useState<{ fileName: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [dailyGoalDraft, setDailyGoalDraft] = useState(() => String(state.settings.dailyGoal));
  const [mockCountDraft, setMockCountDraft] = useState(() => String(state.settings.defaultMockCount));
  const [mockMinutesDraft, setMockMinutesDraft] = useState(() => String(state.settings.defaultMockMinutes));

  useEffect(() => {
    setDailyGoalDraft(String(state.settings.dailyGoal));
  }, [state.settings.dailyGoal]);

  useEffect(() => {
    setMockCountDraft(String(state.settings.defaultMockCount));
  }, [state.settings.defaultMockCount]);

  useEffect(() => {
    setMockMinutesDraft(String(state.settings.defaultMockMinutes));
  }, [state.settings.defaultMockMinutes]);

  function downloadBackup() {
    const dateTag = new Date().toISOString().slice(0, 10);
    const corruptedRaw = getRawCorruptedState(scope);
    if (corruptedRaw !== null) {
      const blob = new Blob([corruptedRaw], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `studydeck-corrupted-raw-${dateTag}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("已导出原始数据", { description: "检测到本机数据损坏，已导出原始未解析文本以便排查恢复。" });
      return;
    }
    const backup = actions.exportBackupFile();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `studydeck-backup-${dateTag}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("备份已导出", { description: "文件只包含学习记录与偏好设置，不包含账号登录凭证。" });
  }

  function applyRestore(text: string, mode: "merge" | "replace") {
    try {
      const result = actions.restoreBackup(text, mode);
      toast.success("备份已恢复", {
        description:
          mode === "replace"
            ? `已替换为 ${result.events} 条学习记录，覆盖 ${result.questions} 道题。`
            : `合并后新增 ${result.events} 条学习记录，覆盖 ${result.questions} 道题。`,
      });
    } catch (error) {
      toast.error("恢复失败", { description: error instanceof Error ? error.message : "文件格式不正确。" });
    }
  }

  async function importBackup(file: File) {
    try {
      const text = await file.text();
      if (restoreMode === "replace") {
        setPendingReplace({ fileName: file.name, text });
        return;
      }
      applyRestore(text, "merge");
    } catch (error) {
      toast.error("读取文件失败", { description: error instanceof Error ? error.message : "无法读取所选文件。" });
    }
  }

  async function syncNow() {
    setBusy(true);
    try {
      const result = await actions.syncNow();
      if (result.ok) {
        toast.success("同步完成", {
          description: result.pending ? `仍有 ${result.pending} 条待上传。` : "本地与云端已对齐。",
        });
      } else {
        toast.error(result.status === "offline" ? "当前离线" : "同步失败", {
          description: result.error ?? "云端暂不可用，本机数据不受影响。",
          actions: [{ label: "重试", onClick: () => void syncNow() }],
        });
      }
    } catch (error) {
      toast.error("同步失败", {
        description: error instanceof Error ? error.message : "云端暂不可用，本机数据不受影响。",
        actions: [{ label: "重试", onClick: () => void syncNow() }],
      });
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await actions.logout();
      toast.success("已退出登录");
    } catch (error) {
      toast.error("退出失败", {
        description: error instanceof Error ? error.message : "云端会话可能仍然有效，请重试。",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Settings"
        title="设置与数据"
        description="本地优先：不登录也能完整练习、模考、复习与备份。登录只用于可选的跨设备同步。"
      />

      {storageError ? (
        <Panel className="border-status-rose-text/30 bg-status-rose-background p-4">
          <p className="text-body-2-semibold text-status-rose-text">本地存储需要注意</p>
          <p className="mt-1 text-caption-1-medium text-text-secondary">{storageError}</p>
        </Panel>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel className="p-5 sm:p-6">
          <SectionHeading
            title="账号与同步"
            description={auth.user ? "当前账号已连接云端，可随时手动同步。" : "未登录；学习进度保存在本机，随时可登录开启跨设备同步。"}
            action={auth.user ? <Chip color="lime" variant="caption">已登录</Chip> : <Chip color="neutral" variant="caption">本机模式</Chip>}
          />
          {auth.user ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3 rounded-2xl bg-background-secondary-default p-4">
                <span className="flex size-10 items-center justify-center rounded-full bg-accent-100 text-body-semibold text-accent-700">
                  {auth.user.username.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-body-2-semibold text-text-primary">{auth.user.username}</p>
                  <p className="text-caption-1-medium text-text-tertiary">
                    {auth.user.role === "admin" ? "管理员" : "普通用户"} · 注册于 {formatDateTime(auth.user.createdAt)}
                  </p>
                </div>
                <span className="ms-auto text-caption-1-medium text-text-tertiary">
                  {sync.status === "syncing"
                    ? "同步中…"
                    : sync.status === "error"
                      ? "同步失败"
                      : sync.status === "offline" || !isOnline
                        ? "离线"
                        : "已同步"}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="small" leadingIcon={RiRefreshLine} isDisabled={busy || sync.status === "syncing"} onClick={() => void syncNow()}>
                  立即同步
                </Button>
                <Button size="small" variant="secondary" leadingIcon={RiLogoutBoxLine} isDisabled={busy} onClick={() => void logout()}>
                  退出登录
                </Button>
              </div>
              {sync.lastError ? <p className="text-caption-1-medium text-status-rose-text">{sync.lastError}</p> : null}
              <p className="text-caption-1-medium text-text-tertiary">
                待上传 {sync.pending} 条记录{sync.lastPulledAt ? ` · 最近同步 ${formatDateTime(sync.lastPulledAt)}` : ""}。云端失败不会影响本地练习。
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3 rounded-2xl bg-background-secondary-default p-4">
                <RiUserLine className="mt-0.5 size-5 shrink-0 text-foreground-icon-secondary" aria-hidden />
                <div>
                  <p className="text-body-2-semibold text-text-primary">可选云端账号</p>
                  <p className="mt-1 text-caption-1-medium text-text-secondary">
                    注册即可用，无需邀请码。你可以继续不登录使用；登录后，本机匿名练习会先询问是否导入当前账号。
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="small" leadingIcon={RiLoginBoxLine} onClick={() => navigate("/cloud")}>
                  登录 / 注册
                </Button>
                <Button size="small" variant="secondary" onClick={() => navigate("/progress")}>
                  查看本机进度
                </Button>
              </div>
            </div>
          )}
          <Divider className="my-5" />
          <div className="flex items-start gap-2 text-caption-1-medium text-text-tertiary">
            <RiCloudLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>登录凭证由服务端安全托管，仅用于跨设备同步，页面脚本无法读取。</p>
          </div>
        </Panel>

        <Panel className="flex flex-col p-5 sm:p-6">
          <SectionHeading title="学习偏好" description="仅影响本机的练习默认值。" />
          <div className="flex flex-col gap-4">
            <Input
              label="每日目标（题）"
              type="number"
              value={dailyGoalDraft}
              onChange={(value) => setDailyGoalDraft(value)}
              onBlur={() => {
                const next = clampInt(dailyGoalDraft, 1, 300, state.settings.dailyGoal);
                setDailyGoalDraft(String(next));
                if (next !== state.settings.dailyGoal) actions.updateSettings({ dailyGoal: next });
              }}
            />
            <Input
              label="模拟默认题量"
              type="number"
              value={mockCountDraft}
              onChange={(value) => setMockCountDraft(value)}
              onBlur={() => {
                const next = clampInt(mockCountDraft, 1, Math.max(1, activeBank.collected), state.settings.defaultMockCount);
                setMockCountDraft(String(next));
                if (next !== state.settings.defaultMockCount) actions.updateSettings({ defaultMockCount: next });
              }}
              hint={`题库当前 ${activeBank.collected} 题`}
            />
            <Input
              label="模拟默认时长（分钟）"
              type="number"
              value={mockMinutesDraft}
              onChange={(value) => setMockMinutesDraft(value)}
              onBlur={() => {
                const next = clampInt(mockMinutesDraft, 1, 300, state.settings.defaultMockMinutes);
                setMockMinutesDraft(String(next));
                if (next !== state.settings.defaultMockMinutes) actions.updateSettings({ defaultMockMinutes: next });
              }}
            />
            <Switch
              isSelected={state.settings.showSourceInPractice}
              onChange={(value) => actions.updateSettings({ showSourceInPractice: value })}
            >
              练习答题后显示来源文件
            </Switch>
            <Switch
              isSelected={state.settings.autoNextOnCorrect}
              onChange={(value) => actions.updateSettings({ autoNextOnCorrect: value })}
            >
              答对后自动跳下一题
            </Switch>
            <Switch
              isSelected={state.settings.studyMode}
              onChange={(value) => actions.updateSettings({ studyMode: value })}
            >
              背题模式（直接显示答案，不计入统计）
            </Switch>
            <div className="flex flex-col gap-1">
              <Switch
                isSelected={state.settings.telemetryEnabled !== false}
                onChange={(value) => actions.updateSettings({ telemetryEnabled: value })}
              >
                匿名学习统计
              </Switch>
              <p className="ps-11 text-caption-1-medium text-text-tertiary">
                仅匿名统计哪道题大家错得多，用于改进体验，不记录个人身份。
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel className="p-5 sm:p-6">
        <SectionHeading
          title="备份与恢复"
          description="导出文件包含答题记录、当前练习进度与偏好设置；不包含账号登录凭证。"
          action={<Button size="small" variant="secondary" leadingIcon={RiDownload2Line} onClick={downloadBackup}>导出备份</Button>}
        />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="rounded-2xl border border-border-button-default p-4">
            <p className="text-body-2-semibold text-text-primary">导入备份</p>
            <p className="mt-1 text-caption-1-medium text-text-secondary">
              导入前会逐条校验文件内容；格式异常的文件不会覆盖现有数据。
            </p>
            <RadioGroup
              aria-label="恢复方式"
              value={restoreMode}
              onChange={(value) => setRestoreMode(value as "merge" | "replace")}
              className="mt-3 flex gap-4"
            >
              <Radio value="merge">合并记录</Radio>
              <Radio value="replace">替换本机数据</Radio>
            </RadioGroup>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importBackup(file);
                event.target.value = "";
              }}
            />
            <Button className="mt-3" size="small" variant="secondary" leadingIcon={RiUpload2Line} onClick={() => fileRef.current?.click()}>
              选择 JSON 文件
            </Button>
          </div>

          <div className="rounded-2xl border border-border-button-default p-4">
            <p className="text-body-2-semibold text-text-primary">清除本机数据</p>
            <p className="mt-1 text-caption-1-medium text-text-secondary">
              只清除当前本机（{auth.user ? auth.user.username : "未登录"}）的答题记录与练习进度；不会删除云端记录，也不会退出账号。
            </p>
            <Button className="mt-3" size="small" variant="danger" leadingIcon={RiDeleteBin6Line} onClick={() => setClearOpen(true)}>
              清除本机学习数据
            </Button>
          </div>
        </div>
      </Panel>

      <Panel className="p-5 sm:p-6">
        <SectionHeading title="隐私与数据说明" description="默认尽量少收集数据，学习记录优先保存在本机。" />
        <ul className="flex list-disc flex-col gap-2 ps-5 text-body-2-regular text-text-secondary">
          <li>开启「匿名学习统计」时，未登录状态仅会以匿名方式汇总题目作答与对错情况，不记录姓名、设备信息或个人身份；可在上方随时关闭。</li>
          <li>管理员只能查看整体的匿名汇总数据，无法查看任何个人的作答详情。匿名统计不等于账号备份，登录后导入本机记录仍需你手动确认。</li>
          <li>退出登录失败时会明确提示，不会伪装成已退出；云端登录状态由服务端统一清理。</li>
          <li>网络或云端不可用时，仍可正常练习、模考与导出备份，未上传的记录会安全保留在本机。</li>
        </ul>
      </Panel>

      <footer className="pb-2 text-center text-caption-1-medium text-text-tertiary">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("studydeck:open-about"))}
          className="cursor-pointer transition-colors hover:text-text-secondary"
        >
          26级 FULIE 制作 · 关于
        </button>
      </footer>

      <Modal isOpen={pendingReplace !== null} onOpenChange={(open) => { if (!open) setPendingReplace(null); }} size="sm">
        <ModalHeader title="确认替换本机数据？" description="当前本机所有学习记录、练习进度与偏好设置将被备份文件覆盖。" />
        <ModalBody>
          <p className="text-body-2-regular text-text-secondary">
            即将导入文件 <span className="font-medium text-text-primary">{pendingReplace?.fileName}</span>。此操作不可撤销，建议先导出当前备份。
          </p>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setPendingReplace(null)}>取消</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (!pendingReplace) return;
              const { text } = pendingReplace;
              setPendingReplace(null);
              applyRestore(text, "replace");
            }}
          >
            确认替换
          </Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={clearOpen} onOpenChange={setClearOpen} size="sm">
        <ModalHeader title="清除本机数据？" description="当前的答题记录、收藏、卡片进度与进行中的练习都会被清除。" />
        <ModalBody>
          <p className="text-body-2-regular text-text-secondary">此操作不可撤销。建议先导出备份。云端记录不会删除。</p>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setClearOpen(false)}>取消</Button>
          <Button
            variant="danger"
            onClick={() => {
              actions.clearLocalData();
              setClearOpen(false);
              toast.success("本机学习数据已清除");
            }}
          >
            确认清除
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}




