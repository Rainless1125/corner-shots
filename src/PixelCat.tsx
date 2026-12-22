import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ACCESSORIES,
  COAT_PALETTES,
  FLOOR_Y,
  ROOM_H,
  ROOM_W,
  SPRITE_H,
  SPRITE_W,
  WALK_CYCLE,
  catTitle,
  formatCompanionTime,
  formatCountdown,
  pickDialogue,
  renderCatRoom,
  type AccessoryId,
  type CatPose,
  type CoatId,
  type DialogueKind,
  type PixelParticle,
} from "./lib/pixelCat";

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

type SimMode = "idle" | "walk" | "groom" | "sleep" | "happy" | "go_eat" | "eat" | "play";

const BOWL_EAT_X = 28;
const CAT_BASE_Y = FLOOR_Y - 6;

export function PixelCat({ active, onToast, onInputFocus }: Props) {
  const [cat, setCat] = useState<CatView | null>(null);
  const [nextSecs, setNextSecs] = useState(1800);
  const [teasing, setTeasing] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [speech, setSpeech] = useState<string | null>(null);
  const [floatBadge, setFloatBadge] = useState<{ id: number; text: string; leftPct: number; gold?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speechTimer = useRef<number>();
  const badgeTimer = useRef<number>();
  const badgeSeq = useRef(1);
  const focusedRef = useRef(false);
  const catRef = useRef<CatView | null>(null);
  const teasingRef = useRef(false);
  const prevCansRef = useRef<number | null>(null);
  const prevMinutesRef = useRef<number | null>(null);
  const dialogueSeed = useRef(1);
  const lastPounceIpcRef = useRef(0);

  catRef.current = cat;
  teasingRef.current = teasing;

  const simRef = useRef({
    mode: "idle" as SimMode,
    modeUntil: 0,
    lastInteract: performance.now(),
    catX: 70,
    targetX: 70,
    facingLeft: true,
    walkDist: 0,
    wandX: 124,
    wandY: 48,
    bowlFilled: false,
    frameTick: 0,
    particles: [] as PixelParticle[],
  });

  const say = useCallback((kind: DialogueKind, customText?: string) => {
    const text = customText ?? pickDialogue(kind, dialogueSeed.current++);
    setSpeech(text);
    clearTimeout(speechTimer.current);
    speechTimer.current = window.setTimeout(() => setSpeech(null), 3400);
  }, []);

  const spawnBurst = useCallback((kind: PixelParticle["kind"], count: number, text?: string, color?: string) => {
    const s = simRef.current;
    const cx = s.catX + SPRITE_W / 2;
    const cy = CAT_BASE_Y + 4;
    if (kind === "text" && text) {
      const leftPct = Math.max(14, Math.min(86, (cx / ROOM_W) * 100));
      setFloatBadge({ id: badgeSeq.current++, text, leftPct, gold: color !== "#38BDF8" });
      clearTimeout(badgeTimer.current);
      badgeTimer.current = window.setTimeout(() => setFloatBadge(null), 1100);
      return;
    }
    for (let i = 0; i < count; i++) {
      s.particles.push({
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

  // 載入貓咪資料並監聽後端 30 分鐘計時與存檔變更
  useEffect(() => {
    let alive = true;
    const applyView = (next: CatView) => {
      if (!alive) return;
      const hadPrev = prevMinutesRef.current !== null && prevCansRef.current !== null;
      if (hadPrev && next.totalMinutes > (prevMinutesRef.current ?? 0) && next.cans > (prevCansRef.current ?? 0)) {
        say("reward");
        spawnBurst("star", 5, undefined, "#FACC15");
        spawnBurst("text", 1, "+1 罐頭", "#38BDF8");
      }
      prevMinutesRef.current = next.totalMinutes;
      prevCansRef.current = next.cans;
      setCat(next);
      setNextSecs(next.nextRewardSecs);
      setNameDraft((cur) => (focusedRef.current ? cur : next.name));
    };

    invoke<CatView>("get_cat")
      .then((view) => {
        applyView(view);
        if (view.hunger <= 35) say("hungry");
        else say("idle");
      })
      .catch((e) => onToast(String(e)));

    let unlisten: (() => void) | undefined;
    listen<CatView>("cat-changed", (e) => applyView(e.payload)).then((u) => { unlisten = u; }).catch(() => {});

    return () => {
      alive = false;
      unlisten?.();
      clearTimeout(speechTimer.current);
      clearTimeout(badgeTimer.current);
      if (focusedRef.current) onInputFocus(false);
    };
  }, [onToast, onInputFocus, say, spawnBurst]);

  // 視窗開啟時才每秒平順遞減倒數；收起時完全停止計時器零耗電，重新彈出時向後端對時
  useEffect(() => {
    if (!active) return;
    invoke<CatView>("get_cat")
      .then((view) => {
        setCat(view);
        setNextSecs(view.nextRewardSecs);
        prevCansRef.current = view.cans;
        prevMinutesRef.current = view.totalMinutes;
      })
      .catch(() => {});
    const id = window.setInterval(() => {
      setNextSecs((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [active]);

  // 反應互動結果（含升等慶祝與經驗飄字）
  const handleActionResult = useCallback(
    (kind: "pet" | "feed" | "play", res: CatActionResult, wokeUp = false) => {
      setCat(res.cat);
      setNextSecs(res.cat.nextRewardSecs);
      prevCansRef.current = res.cat.cans;
      prevMinutesRef.current = res.cat.totalMinutes;

      if (res.leveledUp > 0) {
        say("levelup", `升到 Lv.${res.cat.level}「${catTitle(res.cat.level)}」啦喵！`);
        spawnBurst("star", 7, undefined, "#FACC15");
        spawnBurst("text", 1, `LV.${res.cat.level}!`, "#FDE047");
        onToast(`${res.cat.name} 升到 Lv.${res.cat.level}！`, "info");
      } else {
        say(wokeUp ? "wake" : kind);
        if (res.expGained > 0) {
          spawnBurst("text", 1, `+${res.expGained} EXP`, "#FDE047");
        }
      }
    },
    [onToast, say, spawnBurst],
  );

  const doPet = useCallback(async () => {
    const s = simRef.current;
    const wokeUp = s.mode === "sleep";
    s.lastInteract = performance.now();
    s.mode = "happy";
    s.modeUntil = performance.now() + 1400;
    s.bowlFilled = false;
    spawnBurst("heart", 3);
    try {
      const res = await invoke<CatActionResult>("pet_cat");
      handleActionResult("pet", res, wokeUp);
    } catch (e) {
      onToast(String(e));
    }
  }, [handleActionResult, onToast, spawnBurst]);

  const doPlay = useCallback(async () => {
    const s = simRef.current;
    const wokeUp = s.mode === "sleep";
    s.lastInteract = performance.now();
    s.mode = "play";
    s.modeUntil = performance.now() + 1300;
    spawnBurst("star", 4);
    spawnBurst("heart", 2);
    try {
      const res = await invoke<CatActionResult>("play_cat");
      handleActionResult("play", res, wokeUp);
    } catch (e) {
      onToast(String(e));
    }
  }, [handleActionResult, onToast, spawnBurst]);

  const doFeed = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await invoke<CatActionResult>("feed_cat");
      setTeasing(false);
      const s = simRef.current;
      s.lastInteract = performance.now();
      s.bowlFilled = true;
      s.mode = "go_eat";
      s.targetX = BOWL_EAT_X;
      s.modeUntil = performance.now() + 4000;
      spawnBurst("heart", 4);
      handleActionResult("feed", res);
    } catch (e) {
      onToast(String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, handleActionResult, onToast, spawnBurst]);

  const toggleTease = () => {
    setTeasing((prev) => {
      const next = !prev;
      if (next) {
        const s = simRef.current;
        s.lastInteract = performance.now();
        if (s.mode === "sleep") {
          s.mode = "idle";
          say("wake");
        } else {
          say("play", "移動滑鼠揮動逗貓棒，點一下就撲過來喵！");
        }
      }
      return next;
    });
  };

  // 像素房間動畫迴圈（只在「療癒貓咪」分頁且視窗顯示時執行，視窗隱藏即完全停轉零耗電）
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(50, Math.max(8, now - lastTs));
      lastTs = now;
      const s = simRef.current;
      s.frameTick += 1;

      const cur = catRef.current;
      const isTease = teasingRef.current;

      // 更新行為狀態機（移動距離同步 4 格自然步態，每走 4.2px 換一格、零打滑）
      if (s.mode === "go_eat") {
        const dx = BOWL_EAT_X - s.catX;
        if (Math.abs(dx) <= 1.4) {
          s.catX = BOWL_EAT_X;
          s.facingLeft = true;
          s.mode = "eat";
          s.modeUntil = now + 2600;
        } else {
          const stepDx = Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.044);
          s.facingLeft = dx < 0;
          s.catX += stepDx;
          s.walkDist += Math.abs(stepDx);
        }
      } else if (s.mode === "eat") {
        s.facingLeft = true;
        if (s.frameTick % 26 === 0) {
          spawnBurst("heart", 1);
        }
        if (now >= s.modeUntil) {
          s.bowlFilled = false;
          s.mode = "happy";
          s.modeUntil = now + 900;
        }
      } else if (isTease && s.mode !== "play") {
        // 逗貓模式：四足小跑追著羽毛，靠近就伸展飛撲！
        const target = Math.max(20, Math.min(ROOM_W - SPRITE_W - 12, s.wandX - SPRITE_W / 2));
        const dx = target - s.catX;
        if (Math.abs(dx) > 7) {
          const stepDx = Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.046);
          s.facingLeft = dx < 0;
          s.catX += stepDx;
          s.walkDist += Math.abs(stepDx);
          s.mode = "walk";
        } else {
          s.facingLeft = s.wandX < s.catX + SPRITE_W / 2;
          s.mode = "play";
          s.modeUntil = now + 900;
          if (now - lastPounceIpcRef.current > 1800) {
            lastPounceIpcRef.current = now;
            void doPlay();
          }
        }
      } else if (s.mode === "happy" || s.mode === "play" || s.mode === "groom") {
        if (now >= s.modeUntil) {
          s.mode = "idle";
          s.modeUntil = now + 2400;
        }
      } else if (s.mode === "walk") {
        const dx = s.targetX - s.catX;
        if (Math.abs(dx) <= 1.2) {
          s.catX = s.targetX;
          s.mode = "idle";
          s.modeUntil = now + 2400 + Math.random() * 2800;
        } else {
          const stepDx = Math.sign(dx) * Math.min(Math.abs(dx), dt * 0.024);
          s.facingLeft = dx < 0;
          s.catX += stepDx;
          s.walkDist += Math.abs(stepDx);
        }
      } else if (s.mode === "sleep") {
        if (s.frameTick % 45 === 0) {
          s.particles.push({
            x: s.catX + (s.facingLeft ? 12 : 34),
            y: CAT_BASE_Y + 12,
            vx: 0.08,
            vy: -0.14,
            life: 52,
            maxLife: 52,
            kind: "zzz",
          });
        }
      } else {
        // idle：偶爾悠閒散步或舔爪洗臉，超過 22 秒沒互動會捲成毛球打盹
        if (now - s.lastInteract > 22000) {
          s.mode = "sleep";
        } else if (now >= s.modeUntil) {
          const roll = Math.random();
          if (roll < 0.52) {
            s.targetX = 36 + Math.random() * 76;
            s.mode = "walk";
          } else if (roll < 0.8) {
            s.mode = "groom";
            s.modeUntil = now + 2600;
          } else {
            s.modeUntil = now + 2000 + Math.random() * 2000;
          }
        }
      }

      // 更新粒子
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 1;
        if (p.life <= 0) s.particles.splice(i, 1);
      }

      // 決定精靈動作影格
      let pose: CatPose = "sit1";
      const t = s.frameTick;
      if (s.mode === "walk" || s.mode === "go_eat") {
        pose = WALK_CYCLE[Math.floor(s.walkDist / 4.2) % WALK_CYCLE.length];
      } else if (s.mode === "groom") {
        pose = Math.floor(t / 22) % 2 === 0 ? "groom1" : "groom2";
      } else if (s.mode === "happy") {
        pose = Math.floor(t / 14) % 2 === 0 ? "happy1" : "happy2";
      } else if (s.mode === "eat") {
        pose = Math.floor(t / 14) % 2 === 0 ? "eat1" : "eat2";
      } else if (s.mode === "play") {
        pose = Math.floor(t / 18) % 2 === 0 ? "play1" : "play2";
      } else if (s.mode === "sleep") {
        pose = Math.floor(t / 34) % 2 === 0 ? "sleep1" : "sleep2";
      } else {
        if (t % 170 >= 162) pose = "blink";
        else pose = Math.floor(t / 28) % 2 === 0 ? "sit1" : "sit2";
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const dark = document.documentElement.dataset.theme !== "light";
          renderCatRoom(ctx, {
            coat: cur?.coat ?? "orange",
            accessory: cur?.accessory ?? "none",
            pose,
            catX: s.catX,
            catY: CAT_BASE_Y,
            facingLeft: s.facingLeft,
            teasing: isTease,
            wandX: s.wandX,
            wandY: s.wandY,
            bowlFilled: s.bowlFilled,
            dark,
            hour: new Date().getHours(),
            frameTick: t,
            particles: s.particles,
          });
        }
      }
      raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [active, doPlay, spawnBurst]);

  const onStageMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!teasing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const lx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * ROOM_W;
    const ly = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * ROOM_H;
    simRef.current.wandX = Math.max(12, Math.min(ROOM_W - 12, lx));
    simRef.current.wandY = Math.max(16, Math.min(FLOOR_Y + 12, ly));
    simRef.current.lastInteract = performance.now();
  };

  const onStageClick = () => {
    if (teasing) {
      lastPounceIpcRef.current = performance.now();
      void doPlay();
    } else {
      void doPet();
    }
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
          aria-label={teasing ? "揮動逗貓棒與貓咪玩耍" : "點擊貓咪摸摸頭"}
          title={teasing ? "移動滑鼠逗貓，點擊讓貓咪撲抓" : "點擊貓咪摸摸頭互動"}
          onMouseMove={onStageMove}
          onClick={onStageClick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onStageClick();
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
        <button type="button" className="cat-btn" onClick={() => { void doPet(); }}>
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
          disabled={!cat || cat.cans <= 0 || busy}
          title={cat && cat.cans > 0 ? "消耗 1 罐頭：飽食 +35、心情 +15、經驗 +40" : "目前沒有罐頭，每 30 分鐘會自動獲得 1 罐"}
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
