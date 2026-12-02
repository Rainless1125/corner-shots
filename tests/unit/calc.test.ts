import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, formatNumber, plainNumber } from "../../src/lib/calc.ts";

const val = (s: string) => {
  const r = evaluate(s);
  assert.ok(r.ok, `${s} → ${JSON.stringify(r)}`);
  return r.value;
};
const err = (s: string) => {
  const r = evaluate(s);
  assert.ok(!r.ok, `${s} 應該失敗,卻得到 ${JSON.stringify(r)}`);
  return r;
};

test("四則運算與優先順序", () => {
  assert.equal(val("1+2*3"), 7);
  assert.equal(val("(1+2)*3"), 9);
  assert.equal(val("10-4-3"), 3);
  assert.equal(val("100/4/5"), 5);
  assert.equal(val("2^3^2"), 512); // 右結合
  assert.equal(val("-2^2"), -4);
  assert.equal(val("2^-1"), 0.5);
  assert.equal(val("-(3+4)"), -7);
  assert.equal(val("2(3+4)"), 14); // 隱含乘法
  assert.equal(val(".5+1"), 1.5);
});

test("浮點誤差會被修掉", () => {
  assert.equal(val("0.1+0.2"), 0.3);
  assert.equal(val("1.1*3"), 3.3);
  assert.equal(val("0.07*100"), 7);
  assert.equal(val("123456789012345+1"), 123456789012346); // 15 位整數仍精確
});

test("百分比:跟一般計算機一樣", () => {
  assert.equal(val("200+5%"), 210);
  assert.equal(val("200-5%"), 190);
  assert.equal(val("200*5%"), 10);
  assert.equal(val("5%"), 0.05);
  assert.equal(val("1200*(1+5%)"), 1260);
});

test("全形、×÷、千分位、空白與結尾的 = 都能接受", () => {
  assert.equal(val("１２００×１．０５"), 1260);
  assert.equal(val("3500 ÷ 4 ="), 875);
  assert.equal(val("3x4"), 12);
  assert.equal(val("1,200 + 1,300"), 2500);
  assert.equal(val("（１＋２）＊３"), 9);
  assert.equal(val("10 − 3"), 7);
});

test("右括號可省略;打到一半不算錯誤", () => {
  assert.equal(val("(1+2"), 3);
  assert.equal(val("2*(3+(4"), 14);
  for (const s of ["12+", "(", "3*", "-"]) assert.equal(err(s).incomplete, true, s);
  assert.equal(err("").incomplete, true);
});

test("錯誤訊息", () => {
  assert.deepEqual(err("1/0"), { ok: false, incomplete: false, message: "不能除以 0" });
  assert.equal(err("1/(2-2)").message, "不能除以 0");
  assert.equal(err("1+2)").message, "括號沒有對上");
  assert.equal(err(")").message, "括號沒有對上");
  assert.equal(err("3#4").message, "看不懂「#」");
  assert.equal(err("1.2.3").message, "看不懂「1.2.3」");
  assert.equal(err("alert(1)").message, "看不懂「a」"); // 不會執行程式碼
  assert.equal(err("10^400").message, "數字太大");
  assert.equal(err("(-8)^0.5").message, "無法計算");
  assert.equal(err("1+".repeat(101)).message, "算式太長");
});

test("數字格式:顯示加千分位,複製不加", () => {
  assert.equal(formatNumber(1260), "1,260");
  assert.equal(formatNumber(-1234567.891), "-1,234,567.891");
  assert.equal(formatNumber(0.3), "0.3");
  assert.equal(formatNumber(999), "999");
  assert.equal(plainNumber(1234567.891), "1234567.891");
  assert.equal(plainNumber(1.5e-7), "0.00000015");
  assert.equal(plainNumber(-2.5e-8), "-0.000000025");
  assert.equal(plainNumber(1e21), "1e+21");
  assert.equal(plainNumber(1e-10), "1e-10");
  const r = evaluate("1/3");
  assert.ok(r.ok);
  assert.equal(r.plain, "0.333333333333333");
  const n = evaluate("-0*5");
  assert.ok(n.ok);
  assert.equal(n.plain, "0"); // 不顯示 -0
});
