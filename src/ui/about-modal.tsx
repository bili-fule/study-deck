import { RiArrowRightUpLine, RiArticleLine, RiImageEditLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";

const OTHER_SITES = [
  {
    name: "fulieblog · 个人博客",
    url: "https://www.xmfu.cn/",
    description: "技术折腾、前端开发与生活随笔",
    icon: RiArticleLine,
  },
  {
    name: "xmfu 图像创作空间",
    url: "https://www.xmfu.cc/",
    description: "在线多模型 AI 图像创作工作台",
    icon: RiImageEditLine,
  },
] as const;

export function AboutModal({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="md">
      <ModalHeader title="关于砺知 StudyDeck" description="26级 FULIE 制作" />
      <ModalBody>
        <div className="flex flex-col gap-5">
          <p className="text-body-2-regular leading-relaxed text-text-secondary">
            由 26级 FULIE 业余制作，个人学习整理工具，供校内同学交流使用。题库来自公开/个人整理快照，仅供参考。
          </p>

          <div>
            <p className="mb-2 text-caption-1-semibold text-text-tertiary">我的其它站点</p>
            <div className="flex flex-col gap-2">
              {OTHER_SITES.map((site) => {
                const Icon = site.icon;
                return (
                  <a
                    key={site.url}
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-center gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default px-3.5 py-3 transition-colors hover:border-border-button-hover hover:bg-background-primary-hover"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background-primary-default text-foreground-icon-secondary">
                      <Icon className="size-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body-2-semibold text-text-primary">{site.name}</span>
                      <span className="block truncate text-caption-1-regular text-text-tertiary">{site.description}</span>
                    </span>
                    <RiArrowRightUpLine
                      className="size-4 shrink-0 text-text-tertiary transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-text-primary"
                      aria-hidden
                    />
                  </a>
                );
              })}
            </div>
          </div>

          <p className="rounded-xl bg-background-secondary-default px-3.5 py-2.5 text-caption-1-regular leading-relaxed text-text-tertiary">
            站点仅匿名统计哪道题大家错得多，用于改进体验，不记录个人身份。
          </p>
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          关闭
        </Button>
      </ModalFooter>
    </Modal>
  );
}
