import { useSyncExternalStore } from "react";

function subscribe(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function snapshot(): string {
  return window.location.hash.replace(/^#/, "") || "/";
}

export function useRoute(): string {
  return useSyncExternalStore(subscribe, snapshot, () => "/");
}

export function navigate(path: string): void {
  const next = path.startsWith("/") ? path : `/${path}`;
  if (window.location.hash !== `#${next}`) window.location.hash = next;
}

export function routePath(route: string): string {
  return route.split("?")[0] || "/";
}

export function routeQuery(route: string): URLSearchParams {
  return new URLSearchParams(route.split("?")[1] ?? "");
}

export function isFocusRoute(path: string): boolean {
  return path === "/session" || path === "/exam";
}

const ROUTE_TITLES: Record<string, string> = {
  "/": "学习概览",
  "/practice": "开始练习",
  "/session": "练习中",
  "/mock": "模拟考试",
  "/exam": "模拟考试中",
  "/result": "考试复盘",
  "/mistakes": "错题本",
  "/review": "错题本",
  "/favorites": "收藏夹",
  "/bank": "题库浏览",
  "/cards": "知识卡",
  "/cram": "考前速记",
  "/progress": "学习进度",
  "/settings": "设置与数据",
  "/cloud": "云端账号",
  "/auth": "云端账号",
  "/admin": "管理后台",
};

export function routeTitle(path: string): string {
  if (path.startsWith("/result/")) return "考试复盘";
  return ROUTE_TITLES[path] ?? "页面不存在";
}
