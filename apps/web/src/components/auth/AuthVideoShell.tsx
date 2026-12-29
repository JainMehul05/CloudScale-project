"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";

export function AuthVideoShell({ children }: { children: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const chamberGlowRef = useRef<HTMLDivElement>(null);
  const cardSpotRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    };
  }, []);

  const handleVideoError = () => {
    if (retryCountRef.current < 1) {
      retryCountRef.current += 1;
      retryTimerRef.current = window.setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.load();
        void video.play().catch(() => undefined);
      }, 750);
      return;
    }
    setVideoFailed(true);
  };
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [userEnabledMotion, setUserEnabledMotion] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = matchMedia("(max-width: 960px)");
    const update = () => {
      const desktop = !narrow.matches;
      setIsDesktop(desktop);
      const allowed = desktop && (!reduced.matches || userEnabledMotion);
      setMotionAllowed(allowed);
      if (!allowed) setReady(false);
    };
    const updateVisibility = () => setHidden(document.hidden);
    update();
    updateVisibility();
    reduced.addEventListener("change", update);
    narrow.addEventListener("change", update);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      reduced.removeEventListener("change", update);
      narrow.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, [userEnabledMotion]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Explicitly set muted DOM properties so SSR hydration never blocks autoplay.
    video.defaultMuted = true;
    video.muted = true;
    const ensurePlay = () => {
      if (document.hidden || paused || !motionAllowed) {
        video.pause();
      } else if (video.paused && !videoFailed) {
        void video.play().catch(() => undefined);
      }
    };
    ensurePlay();
    video.addEventListener("canplay", ensurePlay);
    document.addEventListener("visibilitychange", ensurePlay);
    return () => {
      video.removeEventListener("canplay", ensurePlay);
      document.removeEventListener("visibilitychange", ensurePlay);
    };
  }, [videoFailed, motionAllowed, paused]);

  useEffect(() => {
    const pane = paneRef.current;
    const glow = chamberGlowRef.current;
    const spot = cardSpotRef.current;
    const card = cardRef.current;
    if (!pane || !glow || !spot || !card || !motionAllowed || paused) return;

    let raf = 0;
    let active = false;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let cardTargetX = 0;
    let cardTargetY = 0;
    let cardCurrentX = 0;
    let cardCurrentY = 0;

    const tick = () => {
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      cardCurrentX += (cardTargetX - cardCurrentX) * 0.16;
      cardCurrentY += (cardTargetY - cardCurrentY) * 0.16;

      // Direct transform writes keep pointer light tracking composite-only with zero React re-renders.
      glow.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) translate(-50%, -50%)`;
      spot.style.transform = `translate3d(${cardCurrentX}px, ${cardCurrentY}px, 0) translate(-50%, -50%)`;

      const settled =
        Math.abs(targetX - currentX) < 0.25 &&
        Math.abs(targetY - currentY) < 0.25 &&
        Math.abs(cardTargetX - cardCurrentX) < 0.25 &&
        Math.abs(cardTargetY - cardCurrentY) < 0.25;
      if (!settled && !document.hidden) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = 0;
      }
    };

    const startLoop = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (document.hidden || event.pointerType !== "mouse") return;
      const paneRect = pane.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      targetX = event.clientX - paneRect.left;
      targetY = event.clientY - paneRect.top;
      cardTargetX = event.clientX - cardRect.left;
      cardTargetY = event.clientY - cardRect.top;
      if (!active) {
        active = true;
        glow.style.opacity = "1";
        spot.style.opacity = "1";
      }
      startLoop();
    };

    const onPointerLeave = () => {
      active = false;
      glow.style.opacity = "0";
      spot.style.opacity = "0";
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    pane.addEventListener("pointermove", onPointerMove, { passive: true });
    pane.addEventListener("pointerleave", onPointerLeave, { passive: true });
    window.addEventListener("blur", onPointerLeave);
    document.addEventListener("visibilitychange", onPointerLeave);
    return () => {
      pane.removeEventListener("pointermove", onPointerMove);
      pane.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onPointerLeave);
      document.removeEventListener("visibilitychange", onPointerLeave);
      onPointerLeave();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [motionAllowed, paused]);

  return (
    <div className="auth-split-shell" data-motion-paused={paused || !motionAllowed || hidden}>
      <section className="auth-media-pane" aria-label="CloudScale deployment infrastructure">
        {!videoFailed && motionAllowed && (
          <video
            ref={videoRef}
            className="auth-pane-video"
            data-ready={ready}
            src="/videos/cloudscale-auth.mp4"
            poster="/videos/cloudscale-auth-poster.jpg"
            muted
            loop
            playsInline
            preload="auto"
            disablePictureInPicture
            onLoadedData={() => setReady(true)}
            onCanPlay={() => setReady(true)}
            onPlaying={() => setReady(true)}
            onError={handleVideoError}
          />
        )}
        <div
          className="auth-pane-poster"
          data-visible={videoFailed || !ready || !motionAllowed}
          style={{ backgroundImage: "url('/videos/cloudscale-auth-poster.jpg')" }}
          aria-hidden="true"
        />
        <div className="auth-pane-scrim" aria-hidden="true" />

        <div className="auth-media-brand">
          <Link href="/" className="auth-brand" aria-label="CloudScale home">
            <Wordmark />
          </Link>
          {isDesktop && (
            <button
              type="button"
              className="auth-motion-toggle"
              onClick={() => {
                if (!motionAllowed) {
                  setUserEnabledMotion(true);
                  setPaused(false);
                } else {
                  setPaused(value => !value);
                }
              }}
            >
              {!motionAllowed ? "Enable animation" : paused ? "Resume animation" : "Pause animation"}
            </button>
          )}
        </div>

        <div className="auth-media-caption">
          <p className="auth-editorial-eyebrow">Self-hosted deployment platform</p>
          <p className="auth-editorial-headline">
            Your code.
            <br />
            Your infrastructure.
          </p>
          <div className="auth-editorial-meta">
            <span>GitHub</span>
            <i aria-hidden="true" />
            <span>Docker</span>
            <i aria-hidden="true" />
            <span>Runtime</span>
          </div>
        </div>
      </section>

      <aside className="auth-form-pane" id="auth-main" ref={paneRef}>
        {/* Animated volumetric light chamber behind the frosted glass card */}
        <div className="auth-chamber-bg" aria-hidden="true">
          <div className="auth-chamber-grid" />
          <div className="auth-orb auth-orb-gold" />
          <div className="auth-orb auth-orb-amber" />
          <div className="auth-orb auth-orb-ivory" />
          <div className="auth-chamber-beam" />
          <div className="auth-chamber-cursor-glow" ref={chamberGlowRef} />
        </div>

        <div className="auth-form-topbar">
          <Link href="/" className="auth-home-link">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to home</span>
          </Link>
          <span className="auth-topbar-badge" aria-hidden="true">
            <span className="auth-beacon-dot" />
            <span>CLOUDSCALE · ID</span>
          </span>
        </div>

        <div className="auth-form-center">
          <div className="auth-glass-card" ref={cardRef}>
            <div className="auth-card-spotlight" ref={cardSpotRef} aria-hidden="true" />
            <div className="auth-card-glint" aria-hidden="true" />
            <div className="auth-glass-card-inner">{children}</div>
          </div>
        </div>
      </aside>
    </div>
  );
}
