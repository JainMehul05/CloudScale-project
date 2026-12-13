"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chapterProgress, chapters, createLivingTimeline, lastChapter, type ProjectedAnchor } from "./living-timeline";

const InfrastructureScene = dynamic(() => import("./InfrastructureScene"), { ssr: false });
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const chapterNumber = (index: number) => String(index + 1).padStart(2, "0");
const compactLayout = "(max-width:720px), (max-width:900px) and (orientation:portrait)";

function Poster({ index, hero = false }: { index: number; hero?: boolean }) {
  return <picture className={hero ? "living-hero-poster" : "living-chapter-poster"}>
    <source media="(max-width: 650px)" srcSet={`/living/stage-${index}-600.webp`} />
    {/* Fixed canvas size plus source art direction avoids a second image optimization request. */}
    <img src={`/living/stage-${index}-1200.webp`} alt="" width={1200} height={850}
      decoding="async" loading={hero ? "eager" : "lazy"} fetchPriority={hero ? "high" : "auto"} />
  </picture>;
}

export function LivingInfrastructure() {
  const [timeline] = useState(createLivingTimeline);
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const sequence = useRef<HTMLElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const captionLabel = useRef<HTMLParagraphElement>(null);
  const captionTitle = useRef<HTMLParagraphElement>(null);
  const captionBody = useRef<HTMLParagraphElement>(null);
  const currentNumber = useRef<HTMLElement>(null);
  const leader = useRef<SVGPolylineElement>(null);
  const point = useRef<SVGCircleElement>(null);
  const tag = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = sequence.current;
    const viewport = field.current;
    if (!root || !viewport) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const compact = matchMedia(compactLayout);
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    const articles = Array.from(root.querySelectorAll<HTMLElement>("[data-living-chapter]"));
    let anchors: number[] = [], frame = 0, last = 0, index = 0;
    let near = !("IntersectionObserver" in window), active = false, initialized = false, dirty = true;
    let x = 0, y = 0, easedX = 0, easedY = 0;

    function updatePreferences() {
      active = !reduced.matches && !connection?.saveData;
      const useGraphics = near && active;
      setEnabled(useGraphics);
      if (!useGraphics) setReady(false);
      root?.setAttribute("data-motion", active && near && !document.hidden ? "on" : "off");
      if (!active) resetPointer();
      invalidate();
    }

    function measure() {
      const height = viewport?.parentElement?.clientHeight || innerHeight;
      const readingLine = height * (compact.matches ? 0.78 : 0.58);
      if (root) root.dataset.layout = compact.matches ? "compact" : "wide";
      const scroll = window.scrollY;
      anchors = articles.map(article => {
        const rectangle = article.getBoundingClientRect();
        return rectangle.top + scroll + rectangle.height * 0.42 - readingLine;
      });
      dirty = false;
    }

    function update(now: number) {
      frame = 0;
      if (!root || document.hidden) return;
      if (dirty) measure();
      const elapsed = last ? Math.min(now - last, 64) : 16.7;
      last = now;
      const scroll = window.scrollY;
      const inChapters = scroll + 4 >= (anchors[0] ?? innerHeight);
      if (root.dataset.chapters !== String(inChapters)) root.dataset.chapters = String(inChapters);
      const target = chapterProgress(anchors, scroll);
      const previous = timeline.read();
      const smoothing = !active || !initialized || !near ? 1 : 1 - Math.exp(-elapsed / 64);
      const progress = Math.abs(previous - target) < 0.0006 ? target : previous + (target - previous) * smoothing;
      initialized = true;
      const nextIndex = Math.round(progress * lastChapter);
      if (nextIndex !== index) {
        index = nextIndex;
        root.dataset.stage = String(index);
        if (currentNumber.current) currentNumber.current.textContent = chapterNumber(index);
        if (captionLabel.current) captionLabel.current.textContent = `${chapterNumber(index)} / ${chapters[index].name}`;
        if (captionTitle.current) captionTitle.current.textContent = chapters[index].title;
        if (captionBody.current) captionBody.current.textContent = chapters[index].body;
        if (active && near) {
          caption.current?.getAnimations().forEach(animation => animation.cancel());
          caption.current?.animate([{ opacity: 0.36, transform: "translateY(7px)" }, { opacity: 1, transform: "none" }],
            { duration: 240, easing: "cubic-bezier(.2,.7,.28,1)" });
        }
      }
      timeline.write(progress);
      root.style.setProperty("--lifecycle-progress", progress.toFixed(4));
      if (active && fine.matches) {
        easedX += (x - easedX) * smoothing;
        easedY += (y - easedY) * smoothing;
        root.style.setProperty("--aperture-x", `${(easedX * 42).toFixed(1)}px`);
        root.style.setProperty("--aperture-y", `${(easedY * 30).toFixed(1)}px`);
      }
      if (near && (progress !== target || (active && fine.matches && Math.abs(x - easedX) + Math.abs(y - easedY) > 0.005))) invalidate();
      else last = 0;
    }

    function invalidate() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(update);
    }

    function resize() { dirty = true; invalidate(); }
    function scrollChanged() { if (near) invalidate(); }

    function pointer(event: PointerEvent) {
      if (!active || !fine.matches || event.pointerType === "touch") return;
      x = clamp(event.clientX / innerWidth * 2 - 1, -1, 1);
      y = clamp(event.clientY / innerHeight * 2 - 1, -1, 1);
      invalidate();
    }

    function resetPointer() { x = 0; y = 0; invalidate(); }

    const nearby = "IntersectionObserver" in window ? new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting;
      updatePreferences();
    }, { rootMargin: "120px" }) : null;
    const size = new ResizeObserver(resize);
    nearby?.observe(viewport);
    size.observe(root);
    window.addEventListener("scroll", scrollChanged, { passive: true });
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pageshow", resize);
    window.addEventListener("hashchange", invalidate);
    window.visualViewport?.addEventListener("resize", resize);
    root.addEventListener("pointermove", pointer, { passive: true });
    root.addEventListener("pointerleave", resetPointer);
    document.addEventListener("visibilitychange", updatePreferences);
    reduced.addEventListener("change", updatePreferences);
    connection?.addEventListener?.("change", updatePreferences);
    updatePreferences();
    return () => {
      cancelAnimationFrame(frame);
      nearby?.disconnect();
      size.disconnect();
      window.removeEventListener("scroll", scrollChanged);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pageshow", resize);
      window.removeEventListener("hashchange", invalidate);
      window.visualViewport?.removeEventListener("resize", resize);
      root.removeEventListener("pointermove", pointer);
      root.removeEventListener("pointerleave", resetPointer);
      document.removeEventListener("visibilitychange", updatePreferences);
      reduced.removeEventListener("change", updatePreferences);
      connection?.removeEventListener?.("change", updatePreferences);
    };
  }, [timeline]);

  function positionAnnotation(anchor: ProjectedAnchor, index: number) {
    const label = tag.current;
    if (!label || !leader.current || !point.current) return;
    const progress = timeline.read() * lastChapter;
    const compact = sequence.current?.dataset.layout === "compact";
    const visible = anchor.visible && anchor.x > (compact ? 0.045 : 0.13) && anchor.x < 0.955 && anchor.y > 0.1 && anchor.y < 0.88;
    const opacity = visible ? clamp((0.5 - Math.abs(progress - index)) * 3.4, 0, 1).toFixed(2) : "0";
    const ax = anchor.x * 1000, ay = anchor.y * 1000;
    const right = ax < 655;
    const toX = right ? (compact ? 680 : 842) : (compact ? 320 : 370);
    const aboveModel = compact && sequence.current?.dataset.chapters === "true";
    const toY = compact ? (aboveModel ? 175 : 815) : ay < 510 ? 224 : 790;
    const elbow = toX + (right ? -80 : 80);
    label.style.setProperty("--callout-x", `${toX / 10}%`);
    label.style.setProperty("--callout-y", `${toY / 10}%`);
    label.parentElement?.style.setProperty("--callout-opacity", opacity);
    leader.current.setAttribute("points", `${ax},${ay} ${elbow},${toY} ${toX},${toY}`);
    point.current.setAttribute("cx", String(ax));
    point.current.setAttribute("cy", String(ay));
    if (label.dataset.chapter !== String(index)) {
      label.dataset.chapter = String(index);
      label.textContent = `${chapterNumber(index)} / ${chapters[index].marker}`;
    }
  }

  return <section className="living-sequence" ref={sequence} id="workflow" data-stage="0" data-motion="off"
    data-mode={enabled && ready ? "interactive" : "static"} data-paused={paused} data-chapters="false" aria-label="CloudScale deployment lifecycle">
    <div className="living-sticky">
      <div className="living-atmosphere" aria-hidden="true"><div className="living-light" /><div className="living-grain" /><div className="living-sweep" /></div>
      <div className="living-field" ref={field} aria-hidden="true">
        <div className="living-scale"><i /><i /></div>
        {enabled && <InfrastructureScene stage={0} timeline={timeline} className="living-canvas"
          onReadyChange={setReady} onProjection={positionAnnotation} />}
        <div className="living-annotation">
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" focusable="false">
            <polyline ref={leader} vectorEffect="non-scaling-stroke" />
            <circle ref={point} r="4" vectorEffect="non-scaling-stroke" />
          </svg>
          <span ref={tag} className="living-callout" />
        </div>
      </div>
      <div className="living-caption" aria-hidden="true">
        <div className="living-chapter-copy" ref={caption}>
          <p className="living-chapter-name" ref={captionLabel}>01 / Connect</p>
          <p className="living-chapter-title" ref={captionTitle}>{chapters[0].title}</p>
          <p className="living-chapter-detail" ref={captionBody}>{chapters[0].body}</p>
        </div>
      </div>
      <div className="living-index" aria-hidden="true"><b ref={currentNumber}>01</b><span className="living-index-line"><i /></span><span>06</span><span className="living-illustration-label">Lifecycle illustration</span></div>
      {enabled && <button type="button" className="living-ambient-toggle" aria-label={paused ? "Resume ambient motion" : "Pause ambient motion"}
        title={paused ? "Resume ambient motion" : "Pause ambient motion"} onClick={() => setPaused(value => !value)}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
      </button>}
    </div>

    <div className="living-story">
      <div className="living-intro living-wrap">
        <Poster index={0} hero />
        <div className="living-intro-content">
          <h1 id="living-title">From source<br />to service<span>.</span></h1>
          <p>Build GitHub repositories into Docker workloads. See what every release did, on infrastructure you control.</p>
          <div className="living-hero-actions">
            <Link href="/auth/register" className="living-button">Deploy a project <ArrowUpRight size={19} aria-hidden="true" /></Link>
            <a href="#connect" className="living-discover"><ArrowDown size={17} aria-hidden="true" />Follow a release</a>
          </div>
        </div>
      </div>
      {chapters.map(({ id, name, title, body, marker }, index) => <article className="living-chapter" id={id} key={id} data-living-chapter>
        <Poster index={index} />
        <div className="living-chapter-frame living-wrap">
          <div className="living-chapter-copy">
            <p className="living-chapter-name"><span aria-hidden="true">{chapterNumber(index)}</span>{name}</p>
            <h2>{title}</h2>
            <p className="living-chapter-detail">{body}</p>
            <p className="living-static-marker">{marker} · Conceptual illustration</p>
          </div>
        </div>
      </article>)}
    </div>
  </section>;
}
