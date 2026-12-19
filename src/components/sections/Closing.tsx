import { useEffect, useState, useRef } from "react";
import { doc, getDoc, setDoc, updateDoc, increment } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { WEDDING } from "../../lib/constants";
import { kakaoJavaScriptKey, loadKakaoShare } from "../../lib/kakao";
import { openLoveTerminal } from "../interactive/LoveTerminal";

const baseColors = [
  "#38bdf8",
  "#22d3ee",
  "#fb7185",
  "#fb923c",
  "#a78bfa",
  "#f472b6",
  "#fde68a",
];

const burstEmojis = ["💧", "🔥", "🌈"];
const MAX_BURST_PARTICLES = 180;

type ConfettiParticle = {
  kind: "confetti" | "emoji";
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  rotation: number;
  vr: number;
  wobble: number;
  wobbleSpeed: number;
  size: number;
  life: number;
  maxLife: number;
  color?: string;
  shape?: "rect" | "circle";
  sprite?: HTMLCanvasElement;
};

const emojiSpriteCache = new Map<string, HTMLCanvasElement>();

function getEmojiSprite(emoji: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = emojiSpriteCache.get(emoji);
  if (cached) return cached;

  const spriteSize = 64;
  const canvas = document.createElement("canvas");
  canvas.width = spriteSize;
  canvas.height = spriteSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, spriteSize, spriteSize);
  ctx.font =
    '42px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, spriteSize / 2, spriteSize / 2 + 2);

  emojiSpriteCache.set(emoji, canvas);
  return canvas;
}

async function tryCopy(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback
    }
  }

  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.fontSize = "16px";
    el.style.position = "fixed";
    el.style.top = "0";
    el.style.left = "0";
    el.style.width = "2em";
    el.style.height = "2em";
    el.style.padding = "0";
    el.style.border = "none";
    el.style.outline = "none";
    el.style.boxShadow = "none";
    el.style.background = "transparent";
    el.style.opacity = "0.01";

    document.body.appendChild(el);
    el.focus();
    el.select();
    el.setSelectionRange(0, text.length);

    const successful = document.execCommand("copy");
    document.body.removeChild(el);
    return successful;
  } catch {
    return false;
  }
}

const LIKE_DOC = doc(db, "stats", "likes");
// 테스트 시 5000으로 줄여서 확인 가능
const FLUSH_INTERVAL_MS = 60_000;

export default function Closing() {
  const [likes, setLikes] = useState(0);
  const [copied, setCopied] = useState(false);
  const [showManualCopy, setShowManualCopy] = useState(false);
  const [isLiking, setIsLiking] = useState(false);
  const [showSpecialImage, setShowSpecialImage] = useState(false);
  const [shareReady, setShareReady] = useState(false);
  const [shareError, setShareError] = useState("");

  const lastBurstRef = useRef(0);
  const photoFrameRef = useRef<HTMLDivElement | null>(null);
  const burstCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const burstParticlesRef = useRef<ConfettiParticle[]>([]);
  const burstRafRef = useRef<number | null>(null);
  const burstLastTimeRef = useRef(0);
  const specialImageTimerRef = useRef<number | null>(null);
  const pendingRef = useRef(0);
  const flushTimerRef = useRef<number | null>(null);
  const lastFlushAtRef = useRef(0);
  const terminalTapCountRef = useRef(0);
  const terminalResetTimerRef = useRef<number | null>(null);

  const pageUrl = typeof window !== "undefined" ? window.location.href : "";

  useEffect(() => {
    if (!kakaoJavaScriptKey) return;
    let active = true;
    loadKakaoShare()
      .then(() => {
        if (active) setShareReady(true);
      })
      .catch(() => {
        if (active)
          setShareError(
            "카카오톡 공유를 준비하지 못했어요. 버튼을 눌러 다시 시도하거나 링크를 복사해 주세요.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  const handleKakaoShare = () => {
    if (!shareReady || !window.Kakao) {
      setShareError("공유 기능을 준비하고 있어요. 잠시 후 다시 눌러주세요.");
      loadKakaoShare()
        .then(() => {
          setShareReady(true);
          setShareError("준비됐어요. 공유 버튼을 한 번 더 눌러주세요.");
        })
        .catch(() => {
          setShareError(
            "카카오톡 공유를 불러오지 못했어요. 링크 복사를 이용해 주세요.",
          );
        });
      return;
    }

    const productionUrl = "https://dahoonkk.github.io/wedding-invitation/";
    const invitationUrl = import.meta.env.DEV
      ? new URL(import.meta.env.BASE_URL, window.location.origin).href
      : productionUrl;
    const link = { mobileWebUrl: invitationUrl, webUrl: invitationUrl };
    const kakaoMapUrl = `${invitationUrl}?open=kakaomap`;
    const locationLink = {
      mobileWebUrl: kakaoMapUrl,
      webUrl: kakaoMapUrl,
    };
    const dateLabel = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      dateStyle: "full",
      timeStyle: "short",
    }).format(new Date(`${WEDDING.date}+09:00`));

    try {
      window.Kakao.Share.sendDefault({
        objectType: "feed",
        content: {
          title: `${WEDDING.groom.name} ♥ ${WEDDING.bride.name} 결혼합니다`,
          description: `${dateLabel}\n${WEDDING.location.name}`,
          imageUrl: `${productionUrl}images/2.jpeg`,
          imageWidth: 1500,
          imageHeight: 2100,
          link,
        },
        buttons: [
          { title: "청첩장 보기", link },
          { title: "위치 보기", link: locationLink },
        ],
      });
      setShareError("");
    } catch (error) {
      console.error("[kakao share] failed:", error);
      setShareError(
        "카카오톡 공유를 열지 못했어요. 링크 복사를 이용해 주세요.",
      );
    }
  };

  const handleCreatorMarkTap = () => {
    terminalTapCountRef.current += 1;
    if (terminalResetTimerRef.current) {
      window.clearTimeout(terminalResetTimerRef.current);
    }

    if (terminalTapCountRef.current >= 5) {
      terminalTapCountRef.current = 0;
      openLoveTerminal();
      return;
    }

    terminalResetTimerRef.current = window.setTimeout(() => {
      terminalTapCountRef.current = 0;
    }, 1800);
  };

  // 초기 카운트 로드
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const snap = await getDoc(LIKE_DOC);
        if (!mounted) return;

        if (snap.exists()) {
          setLikes(Number(snap.data().count) || 0);
        } else {
          await setDoc(LIKE_DOC, { count: 0 });
          if (mounted) setLikes(0);
        }
        console.log("[likes] loaded");
      } catch (err) {
        console.error("[likes] load failed:", err);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const flushLikes = async () => {
    const n = pendingRef.current;
    if (n <= 0) return;

    pendingRef.current = 0;
    lastFlushAtRef.current = Date.now();

    try {
      const snap = await getDoc(LIKE_DOC);
      if (!snap.exists()) {
        await setDoc(LIKE_DOC, { count: n });
      } else {
        await updateDoc(LIKE_DOC, { count: increment(n) });
      }
      console.log("[likes] flushed +", n);
    } catch (err) {
      pendingRef.current += n;
      console.error("[likes] flush failed:", err);
    }
  };

  const scheduleFlush = () => {
    const now = Date.now();
    const elapsed = now - lastFlushAtRef.current;
    const wait = Math.max(FLUSH_INTERVAL_MS - elapsed, 0);

    if (flushTimerRef.current) {
      window.clearTimeout(flushTimerRef.current);
    }

    flushTimerRef.current = window.setTimeout(() => {
      flushLikes();
    }, wait);

    console.log(
      "[likes] scheduled flush in",
      wait,
      "ms, pending=",
      pendingRef.current,
    );
  };

  // 페이지 이탈 시 남은 값 저장 시도
  useEffect(() => {
    const onLeave = () => {
      if (pendingRef.current > 0) {
        flushLikes();
      }
    };

    window.addEventListener("pagehide", onLeave);
    window.addEventListener("beforeunload", onLeave);

    return () => {
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("beforeunload", onLeave);
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
    };
  }, []);

  useEffect(() => {
    burstEmojis.forEach((emoji) => {
      getEmojiSprite(emoji);
    });

    return () => {
      if (burstRafRef.current !== null) {
        window.cancelAnimationFrame(burstRafRef.current);
        burstRafRef.current = null;
      }
      if (burstCanvasRef.current) {
        burstCanvasRef.current.remove();
        burstCanvasRef.current = null;
      }
      burstParticlesRef.current = [];
      if (specialImageTimerRef.current) {
        window.clearTimeout(specialImageTimerRef.current);
      }
    };
  }, []);

  const handleCopyLink = async () => {
    const success = await tryCopy(pageUrl);

    if (success) {
      setCopied(true);
      setShowManualCopy(false);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setShowManualCopy(true);
    }
  };

  const ensureBurstCanvas = () => {
    let canvas = burstCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.position = "fixed";
      canvas.style.top = "0px";
      canvas.style.left = "0px";
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.pointerEvents = "none";
      canvas.style.zIndex = "9999";
      canvas.style.background = "transparent";
      document.body.appendChild(canvas);
      burstCanvasRef.current = canvas;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = document.documentElement.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    return { canvas, width, height, dpr };
  };

  const startBurstLoop = () => {
    if (burstRafRef.current !== null) return;
    burstLastTimeRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - burstLastTimeRef.current) / 16.667, 2);
      burstLastTimeRef.current = now;

      const { canvas, width, height, dpr } = ensureBurstCanvas();
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        burstRafRef.current = null;
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const nextParticles: ConfettiParticle[] = [];
      const list = burstParticlesRef.current;

      for (let i = 0; i < list.length; i += 1) {
        const p = list[i];
        p.life += dt;
        if (p.life >= p.maxLife) continue;

        const dragFactor = Math.pow(p.drag, dt);
        p.vx *= dragFactor;
        p.vy = p.vy * dragFactor + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vr * dt;
        p.wobble += p.wobbleSpeed * dt;

        const progress = p.life / p.maxLife;
        const alpha =
          progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);
        if (alpha <= 0.01) continue;

        const popScale =
          p.life < 4
            ? 0.65 + (p.life / 4) * 0.55
            : p.life < 9
              ? 1.2 - ((p.life - 4) / 5) * 0.2
              : 1;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.scale(popScale, popScale);

        if (p.kind === "emoji" && p.sprite) {
          ctx.rotate(p.rotation);
          const half = p.size / 2;
          ctx.drawImage(p.sprite, -half, -half, p.size, p.size);
        } else {
          ctx.rotate(p.rotation);
          ctx.scale(Math.cos(p.wobble) * 0.65 + 0.35, 1);
          ctx.fillStyle = p.color ?? "#fb7185";
          if (p.shape === "circle") {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(
              -p.size * 0.6,
              -p.size * 0.26,
              p.size * 1.2,
              p.size * 0.52,
            );
          }
        }

        ctx.restore();
        nextParticles.push(p);
      }

      burstParticlesRef.current = nextParticles;

      if (nextParticles.length > 0) {
        burstRafRef.current = window.requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, width, height);
        canvas.remove();
        burstCanvasRef.current = null;
        burstRafRef.current = null;
      }
    };

    burstRafRef.current = window.requestAnimationFrame(step);
  };

  const fireSideBurst = () => {
    const width = document.documentElement.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    const photoRect = photoFrameRef.current?.getBoundingClientRect();
    const targetX = photoRect
      ? photoRect.left + photoRect.width * 0.5
      : width * 0.5;
    const targetY = photoRect
      ? photoRect.top + photoRect.height * 0.45
      : height * 0.36;
    const originY = Math.min(
      height - 28,
      Math.max(targetY + 150, height * 0.8),
    );
    const sideOffset = Math.min(width * 0.48, 280);
    const speedScale = Math.min(Math.max(width / 390, 1), 1.35);
    const spawned: ConfettiParticle[] = [];

    const spawnSide = (fromLeft: boolean) => {
      const originX = fromLeft
        ? Math.max(8, targetX - sideOffset)
        : Math.min(width - 8, targetX + sideOffset);
      const baseAngle = Math.atan2(targetY - 40 - originY, targetX - originX);
      const spread = (72 * Math.PI) / 180;

      // 양쪽에서 사진 위쪽·좌우로 크게 뻗어 나가는 색종이 파티클
      for (let i = 0; i < 24; i += 1) {
        const angle = baseAngle + (Math.random() - 0.5) * spread;
        const speed = (17 + Math.random() * 17) * speedScale;
        spawned.push({
          kind: "confetti",
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 0.28,
          drag: 0.962,
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.3,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.14 + Math.random() * 0.12,
          size: 9 + Math.random() * 6,
          life: 0,
          maxLife: 76 + Math.random() * 22,
          color: baseColors[i % baseColors.length],
          shape: i % 4 === 0 ? "circle" : "rect",
        });
      }

      // 양쪽 물, 불, 무지개 이모지 파티클
      for (let i = 0; i < 8; i += 1) {
        const emoji = burstEmojis[i % burstEmojis.length];
        const sprite = getEmojiSprite(emoji);
        if (!sprite) continue;
        const angle = baseAngle + (Math.random() - 0.5) * spread;
        const speed = (15 + Math.random() * 15) * speedScale;
        spawned.push({
          kind: "emoji",
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 0.25,
          drag: 0.964,
          rotation: (Math.random() - 0.5) * 0.6,
          vr: (Math.random() - 0.5) * 0.08,
          wobble: 0,
          wobbleSpeed: 0,
          size: 28 + Math.random() * 10,
          life: 0,
          maxLife: 82 + Math.random() * 22,
          sprite,
        });
      }
    };

    const spawnCenterPop = () => {
      const centerX = targetX;
      const centerY = targetY + 12;

      for (let i = 0; i < 20; i += 1) {
        const angle = -Math.PI + Math.random() * Math.PI * 2;
        const speed = (10 + Math.random() * 16) * speedScale;
        spawned.push({
          kind: "confetti",
          x: centerX,
          y: centerY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 3,
          gravity: 0.26,
          drag: 0.958,
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.34,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.16 + Math.random() * 0.14,
          size: 9 + Math.random() * 5,
          life: 0,
          maxLife: 70 + Math.random() * 20,
          color: baseColors[i % baseColors.length],
          shape: i % 3 === 0 ? "circle" : "rect",
        });
      }

      for (let i = 0; i < 8; i += 1) {
        const emoji = burstEmojis[i % burstEmojis.length];
        const sprite = getEmojiSprite(emoji);
        if (!sprite) continue;
        const angle = (i / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const speed = (10 + Math.random() * 13) * speedScale;
        spawned.push({
          kind: "emoji",
          x: centerX,
          y: centerY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 3,
          gravity: 0.23,
          drag: 0.96,
          rotation: (Math.random() - 0.5) * 0.5,
          vr: (Math.random() - 0.5) * 0.08,
          wobble: 0,
          wobbleSpeed: 0,
          size: 28 + Math.random() * 10,
          life: 0,
          maxLife: 76 + Math.random() * 20,
          sprite,
        });
      }
    };

    spawnSide(true);
    spawnSide(false);
    spawnCenterPop();

    const combined = [...burstParticlesRef.current, ...spawned];
    burstParticlesRef.current =
      combined.length > MAX_BURST_PARTICLES
        ? combined.slice(combined.length - MAX_BURST_PARTICLES)
        : combined;

    ensureBurstCanvas();
    startBurstLoop();
  };

  const handleLike = () => {
    setIsLiking(true);
    setTimeout(() => setIsLiking(false), 300);

    setShowSpecialImage(true);
    if (specialImageTimerRef.current) {
      window.clearTimeout(specialImageTimerRef.current);
    }
    specialImageTimerRef.current = window.setTimeout(() => {
      setShowSpecialImage(false);
      specialImageTimerRef.current = null;
    }, 4000);

    // UI 즉시 +1
    setLikes((prev) => prev + 1);
    pendingRef.current += 1;

    // DB는 1분 간격으로 모아서 저장
    scheduleFlush();

    const now = Date.now();
    if (now - lastBurstRef.current > 200) {
      lastBurstRef.current = now;
      fireSideBurst();
    }
  };

  return (
    <section className="relative px-5 pt-10 pb-8 flex flex-col items-center overflow-hidden">
      <div className="absolute bottom-0 left-0 right-0 h-80 bg-gradient-to-t from-sky-100/35 via-rose-50/20 to-transparent blur-3xl pointer-events-none" />

      <div className="flex flex-col items-center mb-8">
        <p className="section-heading-label text-[12px] md:text-[13px] tracking-[0.28em] text-rose-400 font-extrabold">
          THANK YOU
        </p>
        <span className="mt-2 w-6 h-px bg-rose-300/70" />
      </div>

      <div ref={photoFrameRef} className="relative w-full max-w-[380px] mb-8">
        <div className="absolute -inset-2 rounded-[32px] bg-gradient-to-br from-rose-200/30 via-white/10 to-sky-200/30 blur-xl pointer-events-none" />
        <div className="relative rounded-[28px] overflow-hidden border border-white/80 shadow-[0_12px_36px_rgba(0,0,0,0.06)] aspect-[4/3] bg-white">
          <img
            src={`${import.meta.env.BASE_URL}images/no_gallery/23.png`}
            alt={showSpecialImage ? "" : "Together forever"}
            aria-hidden={showSpecialImage}
            width={1575}
            height={2100}
            loading="lazy"
            decoding="async"
            sizes="(max-width: 380px) 100vw, 380px"
            className={`block h-full w-full object-cover object-center transition-opacity duration-[1200ms] ease-in-out ${showSpecialImage ? "opacity-0" : "opacity-100"}`}
          />
          <img
            src={`${import.meta.env.BASE_URL}images/no_gallery/last_disney.png`}
            alt={showSpecialImage ? "Together forever special photo" : ""}
            aria-hidden={!showSpecialImage}
            width={1575}
            height={2100}
            loading="lazy"
            decoding="async"
            sizes="(max-width: 380px) 100vw, 380px"
            className={`absolute inset-0 h-full w-full object-cover object-center transition-all duration-[1200ms] ease-in-out ${showSpecialImage ? "scale-100 opacity-100" : "scale-[1.02] opacity-0"}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent pointer-events-none" />
        </div>
      </div>

      <div className="text-center space-y-3 mb-8">
        <p
          className="text-[30px] md:text-[34px] leading-tight
                     bg-clip-text text-transparent
                     bg-gradient-to-r from-sky-500 via-rose-400 to-orange-400 font-medium"
          style={{ fontFamily: "var(--font-script-en)" }}
        >
          Together, forever.
        </p>

        <div className="w-8 h-px bg-gradient-to-r from-transparent via-stone-300 to-transparent mx-auto" />

        <div className="flex flex-col items-center gap-1.5 text-[9px] uppercase tracking-[0.2em] text-stone-400">
          <button
            type="button"
            onClick={handleCreatorMarkTap}
            aria-label="숨겨진 개발자 이스터에그 열기"
            className="rounded-sm text-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-300"
          >
            Made by us, with love
          </button>
          <span className="font-medium text-stone-700 normal-case tracking-wide flex items-center gap-1.5 text-[12px]">
            <span>다훈</span>
            <span className="text-[10px]">💧</span>
            <span className="text-[10px]">×</span>
            <span className="text-[10px]">🔥</span>
            <span>은하</span>
          </span>
        </div>
      </div>

      <div
        className={`mb-3 grid w-full max-w-95 gap-2.5 sm:gap-3 ${
          kakaoJavaScriptKey ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        {kakaoJavaScriptKey && (
          <button
            type="button"
            onClick={handleKakaoShare}
            aria-label="카카오톡으로 청첩장 공유하기"
            className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border border-amber-100/80 bg-amber-50/70 px-1 py-2 text-stone-700 shadow-[0_4px_16px_rgba(87,65,48,0.04)] transition hover:bg-amber-50 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5 text-amber-700/80"
              fill="currentColor"
            >
              <path d="M12 3.5c-5.3 0-9.5 3.4-9.5 7.6 0 2.7 1.8 5 4.5 6.4l-.9 3.3a.45.45 0 0 0 .66.5l4-2.4c.4.05.82.08 1.24.08 5.3 0 9.5-3.4 9.5-7.6S17.3 3.5 12 3.5Z" />
            </svg>
            <span className="whitespace-nowrap text-[11px] font-medium tracking-wide sm:text-[12px]">
              카카오톡 공유
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={handleCopyLink}
          aria-label={copied ? "청첩장 링크 복사 완료" : "청첩장 링크 복사"}
          className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2
                      shadow-[0_4px_16px_rgba(87,65,48,0.04)] transition duration-300 active:scale-95
                      focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300
                      ${
                        copied
                          ? "border-rose-200/80 bg-rose-50/80 text-rose-600"
                          : "border-white/90 bg-white/70 text-stone-700 hover:bg-white/90"
                      }`}
        >
          {copied ? (
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center text-base text-rose-500"
            >
              ✓
            </span>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5 text-stone-500"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.6 1.6" />
              <path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.6-1.6" />
            </svg>
          )}
          <span className="whitespace-nowrap text-[11px] font-medium tracking-wide sm:text-[12px]">
            {copied ? "복사 완료" : "링크 복사"}
          </span>
        </button>

        <button
          type="button"
          onClick={handleLike}
          aria-label={`좋아요 ${likes}개`}
          className={`group flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border border-rose-100/80 bg-rose-50/50 px-1 py-2
                     shadow-[0_4px_16px_rgba(87,65,48,0.04)] text-stone-700 transition duration-300 hover:bg-rose-50/80 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300 ${
                       isLiking ? "scale-105" : ""
                     }`}
        >
          <span
            aria-hidden="true"
            className={`flex h-5 items-center justify-center text-[18px] leading-none text-rose-400 transition-transform duration-200 ${
              isLiking ? "scale-125 rotate-12" : "group-hover:scale-110"
            }`}
          >
            ♥
          </span>
          <span className="max-w-full truncate text-[11px] font-medium tracking-wide tabular-nums sm:text-[12px]">
            좋아요{" "}
            <span className="text-rose-400">{likes.toLocaleString()}</span>
          </span>
        </button>
      </div>

      {shareError && (
        <p
          role="status"
          className="mb-3 px-3 text-center text-[12px] text-stone-600"
        >
          {shareError}
        </p>
      )}

      {showManualCopy && (
        <div className="w-full max-w-sm mt-3 rounded-2xl bg-white/80 backdrop-blur-md border border-white/90 px-4 py-3.5 text-center shadow-sm">
          <p className="text-[12px] text-stone-500 mb-2 leading-relaxed">
            자동 복사가 지원되지 않는 기기입니다.{" "}
            <span className="font-medium text-stone-700">길게 눌러 복사</span>
            해주세요.
          </p>
          <p className="text-[12px] text-stone-800 break-all select-all leading-relaxed font-mono">
            {pageUrl}
          </p>
          <button
            onClick={() => setShowManualCopy(false)}
            className="mt-2.5 text-[11px] text-stone-400 font-medium underline underline-offset-2"
          >
            닫기
          </button>
        </div>
      )}
    </section>
  );
}
