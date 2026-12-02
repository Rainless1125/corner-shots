/**
 * 「工具」分頁計算機的算式解析。自己寫的遞迴下降解析器,不使用 eval。
 *
 * 支援:+ - * / ^ ( ) % 與小數;全形符號、× ÷ x、千分位逗號、結尾的 = 都會自動轉換或忽略。
 * 百分比跟一般計算機一樣:`200+5%` = 210、`200-5%` = 190、`200*5%` = 10、`5%` = 0.05。
 * 右括號可以省略(打到一半也能先看到結果)。
 */

export type CalcResult =
  | { ok: true; value: number; display: string; plain: string }
  /** incomplete:還沒打完(例如結尾是運算子),畫面上不顯示錯誤 */
  | { ok: false; incomplete: boolean; message: string };

export const MAX_EXPR_LEN = 200;

class CalcError extends Error {
  readonly incomplete: boolean;
  constructor(message: string, incomplete = false) { super(message); this.incomplete = incomplete; }
}

type Tok = { t: "num"; v: number } | { t: "op"; v: string };

const CHAR_MAP: Record<string, string> = {
  "＋": "+", "－": "-", "−": "-", "–": "-", "—": "-",
  "×": "*", "x": "*", "X": "*", "＊": "*", "·": "*",
  "÷": "/", "／": "/", "％": "%", "＾": "^",
  "（": "(", "）": ")", "．": ".", "。": ".", "，": ",", "＝": "=",
};

function normalize(src: string): string {
  let s = "";
  for (const ch of src) {
    const code = ch.charCodeAt(0);
    if (code >= 0xff10 && code <= 0xff19) s += String.fromCharCode(code - 0xfee0); // 全形數字
    else s += CHAR_MAP[ch] ?? ch;
  }
  s = s.replace(/\s+/g, "");
  s = s.replace(/=+$/, ""); // 結尾的 = 當作「算出結果」
  // 千分位:逗號左右都是數字才當作分隔符號移除(1,200 → 1200)
  s = s.replace(/(\d),(?=\d)/g, "$1");
  return s;
}

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let j = i;
      while (j < s.length && ((s[j] >= "0" && s[j] <= "9") || s[j] === ".")) j++;
      const raw = s.slice(i, j);
      if (raw === "." || raw.split(".").length > 2) throw new CalcError(`看不懂「${raw}」`);
      out.push({ t: "num", v: Number(raw) });
      i = j;
    } else if ("+-*/^%()".includes(ch)) {
      out.push({ t: "op", v: ch });
      i++;
    } else {
      throw new CalcError(`看不懂「${ch}」`);
    }
  }
  return out;
}

/** pct:這一項是「單獨一個百分比」(例如 5%),用在 a ± b% 的計算方式 */
type Val = { v: number; pct: boolean };

class Parser {
  private i = 0;
  private readonly toks: Tok[];
  constructor(toks: Tok[]) { this.toks = toks; }

  private peek(): Tok | undefined { return this.toks[this.i]; }
  private isOp(v: string) { const p = this.peek(); return p?.t === "op" && p.v === v; }

  parse(): number {
    const r = this.expr();
    const rest = this.peek();
    if (rest) throw new CalcError(rest.t === "op" && rest.v === ")" ? "括號沒有對上" : "算式有誤");
    return r.v;
  }

  // expr := term (('+'|'-') term)*
  private expr(): Val {
    let left = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      const op = (this.toks[this.i++] as { v: string }).v;
      const right = this.term();
      const r = right.pct ? left.v * right.v : right.v; // 200+5% → 200 + 200×5%
      left = { v: op === "+" ? left.v + r : left.v - r, pct: false };
    }
    return left;
  }

  // term := unary (('*'|'/') unary | 緊接 '(' 的隱含乘法)*
  private term(): Val {
    let left = this.unary();
    for (;;) {
      if (this.isOp("*") || this.isOp("/")) {
        const op = (this.toks[this.i++] as { v: string }).v;
        const right = this.unary();
        if (op === "/" && right.v === 0) throw new CalcError("不能除以 0");
        left = { v: op === "*" ? left.v * right.v : left.v / right.v, pct: false };
      } else if (this.isOp("(")) {
        left = { v: left.v * this.unary().v, pct: false }; // 2(3+4)
      } else {
        return left;
      }
    }
  }

  // unary := ('-'|'+') unary | power
  private unary(): Val {
    if (this.isOp("-")) { this.i++; const r = this.unary(); return { v: -r.v, pct: r.pct }; }
    if (this.isOp("+")) { this.i++; return this.unary(); }
    return this.power();
  }

  // power := postfix ('^' unary)?  (右結合:2^3^2 = 2^9)
  private power(): Val {
    const base = this.postfix();
    if (!this.isOp("^")) return base;
    this.i++;
    const exp = this.unary();
    return { v: Math.pow(base.v, exp.v), pct: false };
  }

  // postfix := primary '%'*
  private postfix(): Val {
    let r = this.primary();
    while (this.isOp("%")) { this.i++; r = { v: r.v / 100, pct: true }; }
    return r;
  }

  // primary := number | '(' expr ')'   (結尾缺少的右括號自動補上)
  private primary(): Val {
    const tok = this.peek();
    if (!tok) throw new CalcError("算式還沒打完", true);
    if (tok.t === "num") { this.i++; return { v: tok.v, pct: false }; }
    if (tok.v === "(") {
      this.i++;
      const inner = this.expr();
      if (this.isOp(")")) this.i++;
      else if (this.peek()) throw new CalcError("括號沒有對上");
      return { v: inner.v, pct: false };
    }
    if (tok.v === ")") throw new CalcError("括號沒有對上");
    throw new CalcError("算式有誤");
  }
}

/** 修掉浮點誤差(0.1+0.2 → 0.3),保留 15 位有效數字 */
function tidy(v: number): number {
  const r = Number(v.toPrecision(15));
  return Object.is(r, -0) ? 0 : r;
}

/** 複製用:不加千分位,方便貼到 Excel 或其他程式。極大(≥1e21)或極小(<1e-9)才用科學記號 */
export function plainNumber(v: number): string {
  const s = String(v); // JS 的最短表示法,不會帶出 0.30000000000000004 這類尾巴
  const abs = Math.abs(v);
  if (!s.includes("e") || abs >= 1e21 || abs < 1e-9) return s;
  // 1e-9 ~ 1e-7 之間 String() 也會用科學記號,展開成一般小數
  const [mant, expStr] = s.split("e");
  const neg = mant.startsWith("-");
  const digits = (neg ? mant.slice(1) : mant).replace(".", "");
  return (neg ? "-" : "") + "0." + "0".repeat(-Number(expStr) - 1) + digits;
}

/** 畫面顯示用:整數部分加千分位 */
export function formatNumber(v: number): string {
  const s = plainNumber(v);
  if (s.includes("e")) return s;
  const [int, frac] = s.split(".");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? "." + frac : "");
}

export function evaluate(src: string): CalcResult {
  const s = normalize(src);
  if (!s) return { ok: false, incomplete: true, message: "" };
  if (src.length > MAX_EXPR_LEN) return { ok: false, incomplete: false, message: "算式太長" };
  try {
    const raw = new Parser(tokenize(s)).parse();
    if (Number.isNaN(raw)) return { ok: false, incomplete: false, message: "無法計算" };
    if (!Number.isFinite(raw)) return { ok: false, incomplete: false, message: "數字太大" };
    const v = tidy(raw);
    return { ok: true, value: v, display: formatNumber(v), plain: plainNumber(v) };
  } catch (e) {
    if (e instanceof CalcError) return { ok: false, incomplete: e.incomplete, message: e.message };
    throw e;
  }
}
