import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  RiArrowDownSLine,
  RiArticleLine,
  RiCloseLine,
  RiListUnordered,
  RiPlayCircleLine,
  RiSearchLine,
} from "@remixicon/react";
import militaryCramRaw from "../../docs/military-cram.md?raw";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { useStore } from "@/store/app-store";
import { navigate } from "@/lib/router";
import { EmptyState, PageHeader, Panel } from "@/ui/common";
import { cx } from "@/utils/cx";

interface TocItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
}

type MdBlock =
  | { type: "heading"; id: string; level: 1 | 2 | 3; text: string; raw: string }
  | { type: "hr" }
  | { type: "blockquote"; text: string }
  | { type: "table"; headers: string[]; rows: string[][]; raw: string }
  | { type: "ul"; items: string[]; raw: string }
  | { type: "ol"; items: string[]; raw: string }
  | { type: "paragraph"; text: string };

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

function parseMarkdown(source: string): { blocks: MdBlock[]; toc: TocItem[] } {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  const toc: TocItem[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      const text = headingMatch[2].trim();
      const id = `cram-sec-${toc.length}`;
      toc.push({ id, level, text });
      blocks.push({ type: "heading", id, level, text, raw: text });
      i += 1;
      continue;
    }

    if (/^([-*_]){3,}$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", text: quoteLines.join("\n") });
      continue;
    }

    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && !lines[i].trim().startsWith("#")) {
        if (!lines[i].trim()) break;
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const raw = [headers.join(" "), ...rows.map((r) => r.join(" "))].join("\n");
      blocks.push({ type: "table", headers, rows, raw });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items, raw: items.join("\n") });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items, raw: items.join("\n") });
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^([-*_]){3,}$/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join("\n") });
    }
  }

  return { blocks, toc };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(text: string, query: string): ReactNode {
  if (!query) return text;
  const regex = new RegExp(`(${escapeRegExp(query)})`, "gi");
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={idx} className="rounded bg-status-yellow-background px-0.5 text-text-primary">
        {part}
      </mark>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

function renderInline(text: string, query: string): ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-text-primary">
          {highlightText(token.slice(2, -2), query)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-background-secondary-default px-1.5 py-0.5 font-mono text-[0.88em] text-text-primary"
        >
          {highlightText(token.slice(1, -1), query)}
        </code>
      );
    }
    return <Fragment key={idx}>{highlightText(token, query)}</Fragment>;
  });
}

function blockSearchText(block: MdBlock): string {
  switch (block.type) {
    case "heading":
      return block.raw;
    case "blockquote":
    case "paragraph":
      return block.text;
    case "table":
    case "ul":
    case "ol":
      return block.raw;
    case "hr":
      return "";
  }
}

export function CramPage() {
  const { activeBank, actions } = useStore();
  const [query, setQuery] = useState("");
  const [tocOpen, setTocOpen] = useState(false);

  const parsed = useMemo(() => parseMarkdown(militaryCramRaw), []);
  const trimmedQuery = query.trim();

  const { filteredBlocks, matchCount } = useMemo(() => {
    if (!trimmedQuery) return { filteredBlocks: parsed.blocks, matchCount: 0 };
    const lower = trimmedQuery.toLowerCase();
    const regex = new RegExp(escapeRegExp(trimmedQuery), "gi");
    let count = 0;

    // Group blocks by heading so matching content keeps its parent heading context.
    const result: MdBlock[] = [];
    let pendingHeadings: MdBlock[] = [];

    for (const block of parsed.blocks) {
      if (block.type === "hr") continue;
      if (block.type === "heading") {
        // Keep only ancestor headings of higher level.
        pendingHeadings = pendingHeadings.filter((h) => h.type === "heading" && h.level < block.level);
        if (block.text.toLowerCase().includes(lower)) {
          const hits = block.text.match(regex)?.length ?? 0;
          count += hits;
          result.push(...pendingHeadings, block);
          pendingHeadings = [];
        } else {
          pendingHeadings.push(block);
        }
        continue;
      }

      if (block.type === "table") {
        const headerMatches = block.headers.some((h) => h.toLowerCase().includes(lower));
        const matchedRows = headerMatches
          ? block.rows
          : block.rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(lower)));
        if (headerMatches || matchedRows.length > 0) {
          const text = [block.headers.join(" "), ...matchedRows.map((r) => r.join(" "))].join(" ");
          count += text.match(regex)?.length ?? 0;
          if (pendingHeadings.length > 0) {
            result.push(...pendingHeadings);
            pendingHeadings = [];
          }
          result.push({ ...block, rows: matchedRows });
        }
        continue;
      }

      const text = blockSearchText(block);
      if (text.toLowerCase().includes(lower)) {
        count += text.match(regex)?.length ?? 0;
        if (pendingHeadings.length > 0) {
          result.push(...pendingHeadings);
          pendingHeadings = [];
        }
        result.push(block);
      }
    }

    return { filteredBlocks: result, matchCount: count };
  }, [parsed.blocks, trimmedQuery]);

  function scrollToSection(id: string) {
    setTocOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (activeBank.bankId !== "bank_chaoxing_military_theory") {
    return (
      <div className="animate-rise">
        <Panel>
          <EmptyState
            icon={RiArticleLine}
            title={`「${activeBank.shortTitle}」暂无考前速记`}
            description="目前仅军事理论题库提供考前速记手册，你可以一键切换查看或返回继续刷题。"
            actionLabel="切换到军事理论"
            onAction={() => actions.selectBank("bank_chaoxing_military_theory")}
          />
          <div className="flex justify-center pb-10">
            <Button variant="ghost" size="small" onClick={() => navigate("/")}>
              返回概览
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="animate-rise flex flex-col gap-5">
      <PageHeader
        title="军事理论 · 考前速记"
        description="基于 536 题整理的口诀、判断规则、高频错点与数字对照表。"
        actions={
          <Button leadingIcon={RiPlayCircleLine} onClick={() => navigate("/practice")}>
            去刷军事理论
          </Button>
        }
      />

      {/* 搜索与移动端目录开关 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Input
            aria-label="搜索速记内容"
            placeholder="搜索关键词（如 北斗、国防法、1991、马六甲…）"
            leadingIcon={RiSearchLine}
            value={query}
            onChange={setQuery}
          />
          {trimmedQuery ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="清空搜索"
              className="absolute end-2 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-text-tertiary hover:bg-background-secondary-hover hover:text-text-primary"
            >
              <RiCloseLine className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setTocOpen((prev) => !prev)}
          aria-expanded={tocOpen}
          className="flex h-9 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-2lg border border-border-button-default bg-background-primary-default px-3 text-body-2-medium text-text-primary lg:hidden"
        >
          <span className="flex items-center gap-1.5">
            <RiListUnordered className="size-4 text-text-tertiary" aria-hidden />
            目录导航
          </span>
          <RiArrowDownSLine className={cx("size-4 text-text-tertiary transition-transform", tocOpen && "rotate-180")} aria-hidden />
        </button>
      </div>

      {trimmedQuery ? (
        <p className="text-caption-1-medium text-text-tertiary tabular">
          {matchCount > 0 ? `找到 ${matchCount} 处匹配（已自动过滤非匹配行）` : `未找到与「${trimmedQuery}」相关的内容`}
        </p>
      ) : null}

      {/* 移动端折叠目录 */}
      {tocOpen && !trimmedQuery ? (
        <Panel className="p-3 lg:hidden">
          <TocList items={parsed.toc} onSelect={scrollToSection} />
        </Panel>
      ) : null}

      {/* 正文 + 桌面端侧边目录 */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px] lg:items-start">
        <Panel as="article" className="min-w-0 p-5 sm:p-7">
          {filteredBlocks.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-body-2-semibold text-text-primary">没有匹配结果</p>
              <p className="mt-1 text-caption-1-regular text-text-tertiary">试试更短的关键词，或清空搜索查看完整手册。</p>
              <Button className="mt-4" size="small" variant="secondary" onClick={() => setQuery("")}>
                清空搜索
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5 text-body-2-regular leading-relaxed text-text-secondary">
              {filteredBlocks.map((block, index) => {
                switch (block.type) {
                  case "heading":
                    if (block.level === 1) {
                      return (
                        <h2
                          key={index}
                          id={block.id}
                          className="mt-6 scroll-mt-20 border-b border-separator-border pb-2 text-title-2-semibold text-text-primary first:mt-0"
                        >
                          {renderInline(block.text, trimmedQuery)}
                        </h2>
                      );
                    }
                    if (block.level === 2) {
                      return (
                        <h3 key={index} id={block.id} className="mt-5 scroll-mt-20 text-title-3-semibold text-text-primary">
                          {renderInline(block.text, trimmedQuery)}
                        </h3>
                      );
                    }
                    return (
                      <h4 key={index} id={block.id} className="mt-3 scroll-mt-20 text-body-semibold text-text-primary">
                        {renderInline(block.text, trimmedQuery)}
                      </h4>
                    );

                  case "hr":
                    return <hr key={index} className="my-2 border-separator-border" />;

                  case "blockquote":
                    return (
                      <blockquote
                        key={index}
                        className="rounded-xl border-s-3 border-accent-500 bg-background-accent-subtle px-4 py-2.5 text-body-2-regular text-text-secondary"
                      >
                        {renderInline(block.text, trimmedQuery)}
                      </blockquote>
                    );

                  case "table":
                    return (
                      <div key={index} className="my-1 overflow-x-auto rounded-2xl border border-border-table">
                        <table className="w-full min-w-[380px] border-collapse text-start text-body-2-regular">
                          <thead>
                            <tr className="border-b border-border-table bg-background-secondary-default">
                              {block.headers.map((header, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="px-3.5 py-2.5 text-caption-1-semibold whitespace-nowrap text-text-primary"
                                >
                                  {renderInline(header, trimmedQuery)}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {block.rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className="border-b border-border-table last:border-b-0 odd:bg-background-primary-default even:bg-background-secondary-default/40"
                              >
                                {block.headers.map((_, cIdx) => (
                                  <td key={cIdx} className="px-3.5 py-2 align-top text-text-secondary">
                                    {renderInline(row[cIdx] ?? "", trimmedQuery)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );

                  case "ol":
                    return (
                      <ol key={index} className="list-decimal space-y-1.5 ps-5">
                        {block.items.map((item, iIdx) => (
                          <li key={iIdx}>{renderInline(item, trimmedQuery)}</li>
                        ))}
                      </ol>
                    );

                  case "ul":
                    return (
                      <ul key={index} className="list-disc space-y-1.5 ps-5">
                        {block.items.map((item, iIdx) => (
                          <li key={iIdx}>{renderInline(item, trimmedQuery)}</li>
                        ))}
                      </ul>
                    );

                  case "paragraph":
                    return <p key={index}>{renderInline(block.text, trimmedQuery)}</p>;
                }
              })}
            </div>
          )}
        </Panel>

        <aside className="sticky top-8 hidden lg:block">
          <Panel className="max-h-[calc(100dvh-6rem)] overflow-y-auto p-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-caption-1-semibold text-text-tertiary">
              <RiListUnordered className="size-4" aria-hidden />
              目录导航
            </p>
            <TocList items={parsed.toc} onSelect={scrollToSection} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function TocList({ items, onSelect }: { items: TocItem[]; onSelect: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onSelect(item.id)}
            className={cx(
              "w-full cursor-pointer truncate rounded-lg py-1 text-start text-caption-1-medium transition-colors hover:bg-background-secondary-default hover:text-text-primary",
              item.level === 1
                ? "px-2 font-semibold text-text-primary"
                : item.level === 2
                  ? "pe-2 ps-4 text-text-secondary"
                  : "pe-2 ps-6 text-text-tertiary",
            )}
            title={item.text}
          >
            {item.text}
          </button>
        </li>
      ))}
    </ul>
  );
}
