import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ACCESSORIES,
  COAT_PALETTES,
  ROOM_H,
  ROOM_W,
  catTitle,
  formatCompanionTime,
  formatCountdown,
  pickDialogue,
  renderCatRoom,
  type AccessoryId,
  type CoatId,
  type DialogueKind,
  type PixelParticle,
} from "./lib/pixelCat";
import {
  HALF_W,
  cheerCat,
  createCatSim,
  feedCat,
  flickWand,
  greetCat,
  isAsleep,
  isEating,
  moveCursor,
  moveWand,
  petOnce,
  pokeRoom,
  startTease,
  stepCat,
  strokeEnd,
  strokeMove,
  strokeStart,
  type PetZone,
} from "./lib/catSim";
import { GROUND_Y, createCatAnim, hitZone, renderAnim, updateAnim } from "./lib/catAnim";

export interface CatView {
  name: string;
  coat: CoatId;
  accessory: AccessoryId;
  level: number;
  exp: number;
  expToNext: number;
  cans: number;
  mood: number;
  hunger: number;
  totalMinutes: number;
  progressSeconds: number;
  nextRewardSecs: number;
  totalPets: number;
  totalFeeds: number;
  totalPlays: number;
  adoptedAt: number;
}

interface CatActionResult {
  cat: CatView;
  expGained: number;
  leveledUp: number;
}

interface Props {
  active: boolean;
  onToast: (msg: string, kind?: "info" | "error") => void;
  onInputFocus: (on: boolean) => void;
}

/** 上次畫面上看到的進度與離開時間；放在模組層，切換分頁（元件卸載）後仍記得 */
const memory = {
  seen: null as { cans: number; level: number; totalMinutes: number } | null,
  leftAt: null as number | null,
};

const ZONE_TALK: Record<PetZone, DialogueKind> = { head: "pet", chin: "chin", back: "back", belly: "belly" };

export function PixelCat({ active, onToast, onInputFocus }: Props) {
  const [cat, setCat] = useState<CatView | null>(null);
  const [nextSecs, setNextSecs] = useState(1800);
  const [teasing, setTeasing] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [speech, setSpeech] = useState<string | null>(null);
  const [floatBadge, setFloatBadge] = useState<{ id: number; text: string; leftPct: number; gold?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [eating, setEating] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speechTimer = useRef<number>();
  const badgeTimer = useRef<number>();
  const badgeSeq = useRef(1);
  const focusedRef = useRef(false);
  const catRef = useRef<CatView | null>(null);
  const teasingRef = useRef(false);
  const dialogueSeed = useRef(Math.floor(Math.random() * 60));
  const activeRef = useRef(active);
  const onInputFocusRef = useRef(onInputFocus);
  /** 餵食的經驗值與升級，等牠真的吃到了才慶祝 */
  const mealRef = useRef<CatActionResult | null>(null);

  catRef.current = cat;
  teasingRef.current = teasing;
  activeRef.current = active;
  onInputFocusRef.current = onInputFocus;

  // 用 useState 的初始函式建立，重新渲染時才不會每次都白白配置一份緩衝區
  const [sim] = useState(createCatSim);
  const [anim] = useState(() => createCatAnim(sim));
  const simRef = useRef(sim);
  const animRef = useRef(anim);
  const particlesRef = useRef<PixelParticle[]>([]);

  const say = useCallback((kind: DialogueKind, customText?: string) => {
    const text = customText ?? pickDialogue(kind, dialogueSeed.current++);
    setSpeech(text);
    clearTimeout(speechTimer.current);
    speechTimer.current = window.setTimeout(() => setSpeech(null), 3400);
  }, []);

  const spawnBurst = useCallback((kind: PixelParticle["kind"], count: number, text?: string, color?: string) => {
    const s = simRef.current;
    const cx = s.catX + HALF_W;
    const cy = GROUND_Y - (isAsleep(s) || s.mode === "pet_belly" ? 20 : 32);
    if (kind === "text" && text) {
      const leftPct = Math.max(14, Math.min(86, (cx / ROOM_W) * 100));
      setFloatBadge({ id: badgeSeq.current++, text, leftPct, gold: color !== "#38BDF8" });
      clearTimeout(badgeTimer.current);
      badgeTimer.current = window.setTimeout(() => setFloatBadge(null), 1100);
      return;
    }
    for (let i = 0; i < count; i++) {
      particlesRef.current.push({
        x: cx + (Math.random() - 0.5) * 18,
        y: cy - Math.random() * 5,
        vx: (Math.random() - 0.5) * 0.28,
        vy: -0.24 - Math.random() * 0.16,
        life: 38 + Math.floor(Math.random() * 16),
        maxLife: 54,
        kind,
        color,
      });
    }
  }, []);

  const celebrateLevel = useCallback((view: CatView) => {
    say("levelup", `升到 Lv.${view.level}「${catTitle(view.level)}」啦喵！`);
    spawnBurst("star", 7, undefined, "#FACC15");
    spawnBurst("text", 1, `LV.${view.level}!`, "#FDE047");
    onToast(`${view.name} 升到 Lv.${view.level}！`, "info");
  }, [onToast, say, spawnBurst]);

  const markSeen = (view: CatView) => {
    memory.seen = { cans: view.cans, level: view.level, totalMinutes: view.totalMinutes };
  };

  const applyView = useCallback((view: CatView) => {
    setCat(view);
    setNextSecs(view.nextRewardSecs);
    setNameDraft((cur) => (focusedRef.current ? cur : view.name));
  }, []);

  /** 陪伴獎勵（可能是視窗收起時拿到的）只在看得到的時候慶祝；回傳有沒有慶祝 */
  const celebrateProgress = useCallback((view: CatView): boolean => {
    const seen = memory.seen;
    markSeen(view);
    if (!seen || view.totalMinutes <= seen.totalMinutes) return false;
    const cans = view.cans - seen.cans;
    const leveled = view.level > seen.level;
    if (cans <= 0 && !leveled) return false;
    cheerCat(simRef.current, 1_800);
    if (leveled) {
      celebrateLevel(view);
    } else {
      say("reward", cans > 1 ? `你忙的時候，我攢了 ${cans} 個罐頭喵！` : undefined);
      spawnBurst("star", 5, undefined, "#FACC15");
      spawnBurst("text", 1, `+${cans} 罐頭`, "#38BDF8");
    }
    return true;
  }, [celebrateLevel, say, spawnBurst]);

  // 後端每 30 秒與每次互動都會推送最新狀態
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    listen<CatView>("cat-changed", (e) => {
      if (!alive) return;
      applyView(e.payload);
      if (activeRef.current) celebrateProgress(e.payload);
    }).then((u) => { if (alive) unlisten = u; else u(); }).catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [applyView, celebrateProgress]);

  useEffect(() => () => {
    clearTimeout(speechTimer.current);
    clearTimeout(badgeTimer.current);
    if (focusedRef.current) onInputFocusRef.current(false);
  }, []);

  // 視窗開啟：向後端對時、迎接主人，並開始每秒倒數；收起時計時器完全停止
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const away = memory.leftAt === null ? null : Date.now() - memory.leftAt;
    invoke<CatView>("get_cat")
      .then((view) => {
        if (!alive) return;
        applyView(view);
        const how = greetCat(simRef.current, away, view.hunger);
        if (celebrateProgress(view)) return;
        if (how === "wake") say("wake");
        else if (how === "run") say("greet");
      })
      .catch((e) => onToast(String(e)));
    const id = window.setInterval(() => setNextSecs((s) => (s > 1 ? s - 1 : 0)), 1000);
    return () => {
      alive = false;
      clearInterval(id);
      memory.leftAt = Date.now();
      strokeEnd(simRef.current);
      setSpeech(null);
    };
  }, [active, applyView, celebrateProgress, onToast, say]);

  const doPet = useCallback(async (zone: PetZone, opts: { woke?: boolean; quiet?: boolean } = {}) => {
    spawnBurst("heart", opts.quiet ? 1 : 3);
    if (isEating(simRef.current)) say("eating");
    else if (!opts.quiet) say(opts.woke ? "wake" : ZONE_TALK[zone]);
    try {
      const res = await invoke<CatActionResult>("pet_cat");
      applyView(res.cat);
      markSeen(res.cat);
      if (res.leveledUp > 0) celebrateLevel(res.cat);
      else if (res.expGained > 0) spawnBurst("text", 1, `+${res.expGained} EXP`, "#FDE047");
    } catch (e) {
      onToast(String(e));
    }
  }, [applyView, celebrateLevel, onToast, say, spawnBurst]);

  const doPlay = useCallback(async () => {
    spawnBurst("star", 4);
    say("play");
    try {
      const res = await invoke<CatActionResult>("play_cat");
      applyView(res.cat);
      markSeen(res.cat);
      if (res.leveledUp > 0) celebrateLevel(res.cat);
      else if (res.expGained > 0) spawnBurst("text", 1, `+${res.expGained} EXP`, "#FDE047");
    } catch (e) {
      onToast(String(e));
    }
  }, [applyView, celebrateLevel, onToast, say, spawnBurst]);

  const doFeed = useCallback(async () => {
    if (busy || isEating(simRef.current)) return;
    setBusy(true);
    try {
      const res = await invoke<CatActionResult>("feed_cat");
      mealRef.current = res;
      applyView(res.cat);
      markSeen(res.cat);
      setTeasing(false);
      setEating(true);
      feedCat(simRef.current);
      say("smell");
    } catch (e) {
      onToast(String(e));
    } finally {
      setBusy(false);
    }
  }, [applyView, busy, onToast, say]);

  const toggleTease = () => {
    const on = !teasing;
    setTeasing(on);
    if (!on) return;
    const woke = isAsleep(simRef.current);
    startTease(simRef.current);
    if (woke) say("wake");
    else say("play", "揮動羽毛逗牠，點一下牠就會撲過來喵！");
  };

  // 像素房間動畫迴圈（只在「療癒貓咪」分頁且視窗顯示時執行，視窗隱藏即完全停轉零耗電）
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const s = simRef.current;
      // 高更新率螢幕最多畫 60fps；睡著且沒人逗牠時降到約 20fps，省電也省 CPU
      const resting = isAsleep(s) && !teasingRef.current && (!s.cursor || s.t - s.cursor.at > 1_500);
      if (now - lastTs < (resting ? 45 : 14)) {
        raf = window.requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(50, now - lastTs);
      lastTs = now;
      const cur = catRef.current;
      const isTease = teasingRef.current;

      const events = stepCat(s, dt, { mood: cur?.mood ?? 85, hunger: cur?.hunger ?? 80, teasing: isTease });
      for (const ev of events) {
        if (ev.type === "heart") spawnBurst("heart", 1);
        else if (ev.type === "zzz") {
          particlesRef.current.push({
            x: s.catX + HALF_W + (s.facingLeft ? -12 : 8), y: GROUND_Y - 20,
            vx: 0.08, vy: -0.14, life: 52, maxLife: 52, kind: "zzz",
          });
        } else if (ev.type === "stroke") void doPet(s.stroke?.zone ?? "head", { quiet: true });
        else if (ev.type === "swat") say("swat");
        else if (ev.type === "beg") say(ev.why);
        else if (ev.type === "pounce") {
          if (ev.hit) void doPlay();
          else say("miss");
        } else if (ev.type === "eat_start") {
          say("feed");
          const gained = mealRef.current?.expGained ?? 0;
          if (gained > 0) spawnBurst("text", 1, `+${gained} EXP`, "#FDE047");
        } else if (ev.type === "eat_done") {
          setEating(false);
          const meal = mealRef.current;
          mealRef.current = null;
          if (meal && meal.leveledUp > 0) celebrateLevel(meal.cat);
        }
      }

      // 粒子速度以 60fps 為基準換算，高更新率螢幕也不會變快
      const f = dt / (1000 / 60);
      const ps = particlesRef.current;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.x += p.vx * f;
        p.y += p.vy * f;
        p.life -= f;
        if (p.life <= 0) ps.splice(i, 1);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const dark = document.documentElement.dataset.theme !== "light";
          // 以實體像素的整數倍作畫；取偶數倍，貓的半格像素才會大小一致。上限 4 倍避免高縮放時畫布過大
          const k = Math.min(4, 2 * Math.max(1, Math.ceil((canvas.clientWidth * window.devicePixelRatio) / ROOM_W / 2 - 0.05)));
          if (canvas.width !== ROOM_W * k) {
            canvas.width = ROOM_W * k;
            canvas.height = ROOM_H * k;
          }
          ctx.setTransform(k, 0, 0, k, 0, 0);
          const anim = animRef.current;
          updateAnim(anim, s, dt, isTease);
          const coat = cur?.coat ?? "orange";
          const grid = renderAnim(anim, s, coat, cur?.accessory ?? "none");
          renderCatRoom(ctx, {
            coat,
            grid,
            catX: s.catX + HALF_W,
            groundY: GROUND_Y,
            shadowW: anim.shadow.w,
            shadowDx: anim.shadow.dx,
            lift: s.lift,
            teasing: isTease,
            wandX: s.wandX,
            wandY: s.wandY,
            bowlFilled: s.bowlFilled,
            eaten: s.mode === "eat" ? Math.min(1, (s.t - s.since) / (s.until - s.since)) : 0,
            dark,
            hour: new Date().getHours(),
            frameTick: Math.floor(s.t / (1000 / 60)),
            particles: ps,
          });
        }
      }
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [active, celebrateLevel, doPet, doPlay, say, spawnBurst]);

  /** 視窗座標換算成房間裡的像素座標 */
  const toRoom = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: ((e.clientX - rect.left) / Math.max(rect.width, 1)) * ROOM_W,
      y: ((e.clientY - rect.top) / Math.max(rect.height, 1)) * ROOM_H,
    };
  };

  // 整個面板內牠都會用眼睛跟著游標
  useEffect(() => {
    if (!active) return;
    const onMove = (e: PointerEvent) => {
      const p = toRoom(e);
      if (p) moveCursor(simRef.current, p.x, p.y);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [active]);

  const onStageDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toRoom(e);
    if (!p || e.button !== 0) return;
    const s = simRef.current;
    if (teasing) {
      moveWand(s, p.x, p.y);
      flickWand(s);
      return;
    }
    const zone = hitZone(animRef.current, s, p.x, p.y);
    if (!zone) {
      pokeRoom(s, p.x, p.y);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const woke = isAsleep(s);
    strokeStart(s, zone);
    void doPet(zone, { woke });
  };

  const onStageMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toRoom(e);
    if (!p) return;
    const s = simRef.current;
    if (teasing) moveWand(s, p.x, p.y);
    else strokeMove(s, hitZone(animRef.current, s, p.x, p.y));
    e.currentTarget.style.cursor = teasing ? "" : s.stroke ? "grabbing" : hitZone(animRef.current, s, p.x, p.y) ? "grab" : "default";
  };

  const onStageUp = () => strokeEnd(simRef.current);

  /** 按鈕與鍵盤操作 */
  const petByButton = () => {
    const woke = isAsleep(simRef.current);
    petOnce(simRef.current);
    void doPet("head", { woke });
  };

  const saveName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      onToast("請幫貓咪取個名字");
      return;
    }
    try {
      const updated = await invoke<CatView>("update_cat_profile", { name: trimmed });
      setCat(updated);
      setNameDraft(updated.name);
      onToast(`已改名為「${updated.name}」`, "info");
      say("pet", `我以後就叫${updated.name}囉喵！`);
    } catch (e) {
      onToast(String(e));
    }
  };

  const selectCoat = async (coat: CoatId) => {
    try {
      const updated = await invoke<CatView>("update_cat_profile", { coat });
      setCat(updated);
      spawnBurst("star", 3);
    } catch (e) {
      onToast(String(e));
    }
  };

  const selectAccessory = async (accessory: AccessoryId) => {
    try {
      const updated = await invoke<CatView>("update_cat_profile", { accessory });
      setCat(updated);
      spawnBurst("star", 3);
    } catch (e) {
      onToast(String(e));
    }
  };

  const expPct = cat ? Math.min(100, Math.round((cat.exp / Math.max(1, cat.expToNext)) * 100)) : 0;

  return (
    <section className="cat-box" aria-label="療癒貓咪">
      <div className="cat-head">
        <div className="cat-id">
          <strong className="cat-name">{cat?.name ?? "橘子"}</strong>
          <span className="cat-lv">Lv.{cat?.level ?? 1} · {catTitle(cat?.level ?? 1)}</span>
        </div>
        <div className="cat-rewards">
          <span className="cat-can-pill" title="開著程式每 30 分鐘自動獲得 1 罐頭 +25 EXP">
            罐頭 <b>{cat?.cans ?? 0}</b>
          </span>
          <span className="cat-timer" title="距離下一次 30 分鐘陪伴獎勵">
            {formatCountdown(nextSecs)}
          </span>
        </div>
      </div>

      <div className={`cat-stage-wrap ${teasing ? "is-teasing" : ""}`}>
        <canvas
          ref={canvasRef}
          className="cat-canvas"
          width={ROOM_W}
          height={ROOM_H}
          role="button"
          tabIndex={0}
          aria-label={teasing ? "揮動逗貓棒與貓咪玩耍" : "撫摸貓咪"}
                    onPointerDown={onStageDown}
          onPointerMove={onStageMove}
          onPointerUp={onStageUp}
          onPointerCancel={onStageUp}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (teasing) flickWand(simRef.current);
              else petByButton();
            }
          }}
        />
        {floatBadge && (
          <div
            key={floatBadge.id}
            className={`cat-float ${floatBadge.gold ? "" : "is-can"}`}
            style={{ left: `${floatBadge.leftPct}%` }}
            aria-hidden="true"
          >
            {floatBadge.text}
          </div>
        )}
        {speech && (
          <div className="cat-speech" role="status">
            {speech}
          </div>
        )}
      </div>

      <div className="cat-stats">
        <div className="cat-stat">
          <div className="cat-stat-row">
            <span>經驗</span>
            <span className="cat-stat-val">{cat ? `${cat.exp} / ${cat.expToNext}` : "0 / 60"}</span>
          </div>
          <div className="cat-bar"><div className="cat-fill exp" style={{ width: `${expPct}%` }} /></div>
        </div>
        <div className="cat-stat-pair">
          <div className="cat-stat">
            <div className="cat-stat-row">
              <span>心情</span>
              <span className="cat-stat-val">{cat?.mood ?? 85}%</span>
            </div>
            <div className="cat-bar"><div className="cat-fill mood" style={{ width: `${cat?.mood ?? 85}%` }} /></div>
          </div>
          <div className="cat-stat">
            <div className="cat-stat-row">
              <span>飽食</span>
              <span className="cat-stat-val">{cat?.hunger ?? 80}%</span>
            </div>
            <div className="cat-bar"><div className="cat-fill hunger" style={{ width: `${cat?.hunger ?? 80}%` }} /></div>
          </div>
        </div>
      </div>

      <div className="cat-actions">
        <button type="button" className="cat-btn" title="也可以直接在牠身上來回撫摸，頭、下巴、背和肚子反應都不同" onClick={petByButton}>
          摸摸頭
        </button>
        <button
          type="button"
          className={`cat-btn ${teasing ? "on" : ""}`}
          aria-pressed={teasing}
          onClick={toggleTease}
        >
          {teasing ? "收起逗貓棒" : "逗貓棒"}
        </button>
        <button
          type="button"
          className="cat-btn primary"
          disabled={!cat || cat.cans <= 0 || busy || eating}
          title={eating ? "牠正在吃，等一下喔" : cat && cat.cans > 0 ? "消耗 1 罐頭：飽食 +35、心情 +15、經驗 +40" : "目前沒有罐頭，每 30 分鐘會自動獲得 1 罐"}
          onClick={() => { void doFeed(); }}
        >
          餵罐頭 ({cat?.cans ?? 0})
        </button>
      </div>

      <div className="cat-foot">
        <span className="cat-foot-meta">
          {formatCompanionTime(cat?.totalMinutes ?? 0)} · 每 30 分 +1 罐 +25 EXP
        </span>
        <div className="cat-foot-btns">
          <button
            type="button"
            className={`cat-link ${customOpen ? "on" : ""}`}
            aria-expanded={customOpen}
            onClick={() => setCustomOpen((v) => !v)}
          >
            改名・外觀
          </button>
        </div>
      </div>

      {customOpen && (
        <div className="cat-custom" aria-label="貓咪改名與外觀設定">
          <div className="cat-name-row">
            <input
              type="text"
              className="cat-name-input"
              maxLength={16}
              value={nameDraft}
              aria-label="貓咪名字"
              placeholder="輸入貓咪名字"
              onChange={(e) => setNameDraft(e.target.value)}
              onFocus={() => { focusedRef.current = true; onInputFocus(true); }}
              onBlur={() => { focusedRef.current = false; onInputFocus(false); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveName();
                }
              }}
            />
            <button type="button" className="cat-save-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => { void saveName(); }}>
              改名
            </button>
          </div>

          <div className="cat-pick-group">
            <span className="cat-pick-label">花色</span>
            <div className="cat-chips">
              {COAT_PALETTES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat-chip ${cat?.coat === c.id ? "on" : ""}`}
                  aria-pressed={cat?.coat === c.id}
                  onClick={() => { void selectCoat(c.id); }}
                >
                  <span className="cat-dot" style={{ background: c.swatch }} aria-hidden="true" />
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cat-pick-group">
            <span className="cat-pick-label">配件</span>
            <div className="cat-chips">
              {ACCESSORIES.map((a) => {
                const unlocked = (cat?.level ?? 1) >= a.unlockLevel;
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`cat-chip ${cat?.accessory === a.id ? "on" : ""}`}
                    aria-pressed={cat?.accessory === a.id}
                    disabled={!unlocked}
                    title={unlocked ? a.label : `達 Lv.${a.unlockLevel} 解鎖`}
                    onClick={() => { void selectAccessory(a.id); }}
                  >
                    {a.label}{!unlocked ? ` Lv.${a.unlockLevel}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
