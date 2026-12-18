import type { BankQuestion } from "./types";

export interface SmartExplanation {
  kind: "none" | "duplicate" | "ok";
  text: string;
}

const CODE_HINT_RE =
  /(#include|\bprintf\b|\bscanf\b|\bint\s+|\bvoid\s+|\bchar\s+|\bfloat\s+|\bdouble\s+|\blong\s+|\bstruct\s+|\breturn\b|\bmain\s*\(|[;{}])/;

function normalizeForCompare(raw: string): string {
  return raw.trim().replace(/[\s\p{P}\p{S}]+/gu, "").toLowerCase();
}

/** 按当前选项顺序格式化官方答案，如 "A. 文本 / C. 文本"。 */
export function formatOfficialAnswer(question: BankQuestion): string {
  const answerSet = new Set(question.answerKey);
  const parts = question.options
    .filter((option) => answerSet.has(option.id))
    .map((option) => `${option.label}. ${option.text}`);
  if (parts.length > 0) return parts.join(" / ");
  return question.answerText.join(" / ");
}

/** 识别缺失解析与和题干高度重复的占位解析。 */
export function getSmartExplanation(question: BankQuestion): SmartExplanation {
  const text = (question.explanation ?? "").trim();
  if (!text) return { kind: "none", text: "" };

  const expNorm = normalizeForCompare(text);
  if (!expNorm) return { kind: "none", text: "" };

  const stemNorm = normalizeForCompare(question.stem);
  if (stemNorm.length > 0) {
    if (expNorm === stemNorm) {
      return { kind: "duplicate", text };
    }
    const prefix = stemNorm.slice(0, 20);
    if (
      prefix.length >= 4 &&
      expNorm.includes(prefix) &&
      (expNorm.length <= stemNorm.length * 1.35 || expNorm.startsWith(stemNorm))
    ) {
      return { kind: "duplicate", text };
    }
  }

  return { kind: "ok", text };
}

/** 判断题干是否应按等宽代码样式与保留换行渲染。 */
export function isCodeQuestion(question: BankQuestion, preserveLineBreaks?: boolean): boolean {
  if (preserveLineBreaks === true) return true;
  if (!question.stem.includes("\n")) return false;
  return CODE_HINT_RE.test(question.stem);
}
