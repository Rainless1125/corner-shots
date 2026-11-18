export interface Dated { modifiedMs: number }
export interface Group<T> { key: string; label: string; items: T[] }

const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function dayLabel(ms: number, now: Date): string {
  const d = new Date(ms);
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86_400_000);
  if (diffDays === 0) return "今天";
  if (diffDays === 1) return "昨天";
  const base = `${d.getMonth() + 1}月${d.getDate()}日(週${WEEK[d.getDay()]})`;
  return d.getFullYear() === now.getFullYear() ? base : `${d.getFullYear()}年${base}`;
}

/** 依本地日期分組,保留輸入順序(輸入應已由新到舊排序)。 */
export function groupByDay<T extends Dated>(items: T[], now = new Date()): Group<T>[] {
  const groups: Group<T>[] = [];
  for (const it of items) {
    const key = String(dayStart(new Date(it.modifiedMs)));
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(it);
    else groups.push({ key, label: dayLabel(it.modifiedMs, now), items: [it] });
  }
  return groups;
}
