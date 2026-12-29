"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chapterProgress, chapters, createLivingTimeline, lastChapter, type ProjectedAnchor } from "./living-timeline";
import type { SceneState } from "./InfrastructureScene";
import { FieldEnvironment } from "./FieldEnvironment";

const InfrastructureScene = dynamic(() => import("./InfrastructureScene"), { ssr: false });
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const chapterNumber = (index: number) => String(index + 1).padStart(2, "0");
const compactLayout = "(max-width:720px), (max-width:900px) and (orientation:portrait)";
const motionChoiceKey = "cloudscale:lifecycle-scroll-motion";
const smooth = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const calloutSlots = ["upper-left", "upper-left", "lower-right", "upper-right", "lower-right", "lower-left"] as const;
type Preference = "initial" | "reduced-motion" | "save-data" | "graphics";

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
  const [preference, setPreference] = useState<Preference>("initial");
  const [scene, setScene] = useState<SceneState>("waiting");
  const [paused, setPaused] = useState(false);
  const [motionChoice, setMotionChoice] = useState<"static" | "animated" | null>(null);
  const [activeStage, setActiveStage] = useState(0);
  const enabled = preference === "graphics";
  const interactive = enabled && scene === "ready";
  const sequence = useRef<HTMLElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const currentNumber = useRef<HTMLElement>(null);
  const meter = useRef<HTMLElement>(null);
  const annotation = useRef<HTMLDivElement>(null);
  const annotationSpace = useRef<SVGSVGElement>(null);
  const leader = useRef<SVGPolylineElement>(null);
  const point = useRef<SVGCircleElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const tagPhase = useRef<HTMLParagraphElement>(null);
  const tagName = useRef<HTMLParagraphElement>(null);
  const tagDetail = useRef<HTMLParagraphElement>(null);
  const viewportSize = useRef({ width: 0, height: 0, compact: false });
  const tagSize = useRef({ left: 0, top: 0, width: 0, height: 0, viewportWidth: 0, viewportHeight: 0 });
  const changeMotionChoice = useRef<((animate: boolean) => void) | null>(null);

  useEffect(() => {
    const root = sequence.current;
    const viewport = field.current;
    if (!root || !viewport) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const compact = matchMedia(compactLayout);
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    const articles = Array.from(root.querySelectorAll<HTMLElement>("[data-living-chapter]"));
    let anchors: number[] = [], frame = 0, last = 0, index = 0;
    let near = true, active = false, initialized = false, dirty = true;
    let chosenAnimation = false;
    try { chosenAnimation = sessionStorage.getItem(motionChoiceKey) === "on"; } catch { /* Storage is optional in embeds. */ }

    function chooseAnimation(animate: boolean) {
      chosenAnimation = animate;
      try {
        if (animate) sessionStorage.setItem(motionChoiceKey, "on");
        else sessionStorage.removeItem(motionChoiceKey);
      } catch { /* Apply the choice to this page even if storage is blocked. */ }
      updatePreferences();
    }

    function updatePreferences() {
      const reducedScroll = reduced.matches && !chosenAnimation;
      active = !reducedScroll && !connection?.saveData;
      setPreference(connection?.saveData ? "save-data" : reducedScroll ? "reduced-motion" : "graphics");
      setMotionChoice(reduced.matches && !connection?.saveData ? (chosenAnimation ? "animated" : "static") : null);
      if (!active) setScene("waiting");
      updateActivity();
    }

    function updateActivity() {
      root?.setAttribute("data-motion", active && !reduced.matches && near && !document.hidden ? "on" : "off");
      invalidate();
    }

    function measure() {
      const height = viewport?.parentElement?.clientHeight || innerHeight;
      const readingLine = height * (compact.matches ? 0.78 : 0.58);
      if (root) root.dataset.layout = compact.matches ? "compact" : "wide";
      const width = viewport?.clientWidth || innerWidth;
      viewportSize.current = { width, height, compact: compact.matches };
      annotationSpace.current?.setAttribute("viewBox", `0 0 ${width} ${height}`);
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
      const target = chapterProgress(anchors, scroll);
      const targetEntry = clamp(scroll / Math.max(1, anchors[0] ?? innerHeight), 0, 1);
      const previous = timeline.read();
      const previousEntry = timeline.readEntry();
      const smoothing = !active || !initialized || !near ? 1 : 1 - Math.exp(-elapsed / 48);
      const progress = Math.abs(previous - target) < 0.0006 ? target : previous + (target - previous) * smoothing;
      const entry = Math.abs(previousEntry - targetEntry) < 0.001 ? targetEntry : previousEntry + (targetEntry - previousEntry) * smoothing;
      const inChapters = entry > 0.83;
      if (root.dataset.chapters !== String(inChapters)) root.dataset.chapters = String(inChapters);
      initialized = true;
      const nextIndex = Math.round(progress * lastChapter);
      if (nextIndex !== index) {
        index = nextIndex;
        root.dataset.stage = String(index);
        if (currentNumber.current) currentNumber.current.textContent = chapterNumber(index);
        setActiveStage(index);
      }
      timeline.write(progress, entry);
      if (previous !== progress) {
        root.dataset.progress = progress.toFixed(4);
        if (meter.current) meter.current.style.transform = `scaleX(${0.025 + progress * 0.975})`;
      }
      if (near && (progress !== target || entry !== targetEntry)) invalidate();
      else last = 0;
    }

    function invalidate() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(update);
    }

    function resize() { dirty = true; invalidate(); }
    function scrollChanged() { if (near) invalidate(); }

    const nearby = "IntersectionObserver" in window ? new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting;
      updateActivity();
    }, { rootMargin: "0px" }) : null;
    const size = new ResizeObserver(resize);
    nearby?.observe(root);
    size.observe(root);
    window.addEventListener("scroll", scrollChanged, { passive: true });
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pageshow", resize);
    window.addEventListener("hashchange", invalidate);
    window.visualViewport?.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", updatePreferences);
    reduced.addEventListener("change", updatePreferences);
    connection?.addEventListener?.("change", updatePreferences);
    changeMotionChoice.current = chooseAnimation;
    updatePreferences();
    return () => {
      changeMotionChoice.current = null;
      cancelAnimationFrame(frame);
      nearby?.disconnect();
      size.disconnect();
      window.removeEventListener("scroll", scrollChanged);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pageshow", resize);
      window.removeEventListener("hashchange", invalidate);
      window.visualViewport?.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", updatePreferences);
      reduced.removeEventListener("change", updatePreferences);
      connection?.removeEventListener?.("change", updatePreferences);
    };
  }, [timeline]);

  function positionAnnotation(anchor: ProjectedAnchor, index: number) {
    const box = annotation.current, label = tag.current, line = leader.current, dot = point.current;
    const { width, height, compact } = viewportSize.current;
    if (!box || !label || !line || !dot || !width || !height) return;
    const progress = timeline.read() * lastChapter;
    const presence = anchor.visible
      ? smooth((0.50 - Math.abs(progress - index)) / 0.23) * smooth((timeline.readEntry() - 0.83) / 0.17)
      : 0;
    const ax = Math.round(anchor.x * width * 10) / 10;
    const ay = Math.round(anchor.y * height * 10) / 10;
    const revealing = (presence * 0.65 + 0.35) * presence;
    box.style.opacity = presence.toFixed(3);
    label.style.opacity = smooth((presence - 0.36) / 0.64).toFixed(3);
    const changedChapter = label.dataset.chapter !== String(index);
    if (changedChapter) {
      const chapter = chapters[index];
      label.dataset.chapter = String(index);
      label.dataset.slot = calloutSlots[index];
      if (tagPhase.current) tagPhase.current.textContent = chapter.name;
      if (tagName.current) tagName.current.textContent = chapter.marker;
      if (tagDetail.current) tagDetail.current.textContent = chapter.body;
    }
    if (changedChapter || tagSize.current.viewportWidth !== width || tagSize.current.viewportHeight !== height) {
      tagSize.current = {
        left: label.offsetLeft, top: label.offsetTop, width: label.offsetWidth, height: label.offsetHeight,
        viewportWidth: width, viewportHeight: height,
      };
    }
    const { left: leftEdge, top: topEdge, width: tagWidth, height: tagHeight } = tagSize.current;
    const rightEdge = leftEdge + tagWidth;
    const bottomEdge = topEdge + tagHeight;
    let toX = leftEdge;
    let toY = ay >= bottomEdge ? bottomEdge + 7 : topEdge - 3;
    if (ay >= topEdge && ay < bottomEdge && (ax < leftEdge || ax > rightEdge)) {
      toX = ax < leftEdge ? leftEdge - 6 : rightEdge + 6;
      toY = topEdge + 16;
    }
    const elbow = toX + (ax < toX ? -1 : 1) * Math.min(compact ? 22 : 62, Math.abs(ax - toX) * 0.45);
    line.setAttribute("points", `${ax},${ay} ${elbow.toFixed(1)},${toY.toFixed(1)} ${toX.toFixed(1)},${toY.toFixed(1)}`);
    line.setAttribute("stroke-dashoffset", (1 - revealing).toFixed(3));
    dot.setAttribute("cx", String(ax));
    dot.setAttribute("cy", String(ay));
  }

  return <section className="living-sequence" ref={sequence} id="workflow" data-stage="0" data-progress="0" data-motion="off"
    data-mode={interactive ? "interactive" : "static"} data-scene-status={enabled ? scene : preference}
    data-paused={paused} data-chapters="false" aria-label="CloudScale deployment lifecycle">
    <div className="living-sticky">
      <div className="living-atmosphere" aria-hidden="true">
        <div className="living-light" /><div className="living-grain" /><FieldEnvironment /><div className="living-sweep" />
      </div>
      <div className="living-field" ref={field} aria-hidden="true">
        {enabled && <InfrastructureScene stage={0} timeline={timeline} className="living-canvas"
          onSceneState={setScene} onProjection={positionAnnotation} />}
        <div className="living-annotation" ref={annotation}>
          <svg ref={annotationSpace} preserveAspectRatio="none" focusable="false">
            <polyline ref={leader} pathLength="1" vectorEffect="non-scaling-stroke" />
            <circle ref={point} r="3" vectorEffect="non-scaling-stroke" />
          </svg>
          <div ref={tag} className="living-callout" data-slot={calloutSlots[0]}>
            <p className="living-callout-phase" ref={tagPhase}>{chapters[0].name}</p>
            <p className="living-callout-name" ref={tagName}>{chapters[0].marker}</p>
            <p className="living-callout-detail" ref={tagDetail}>{chapters[0].body}</p>
          </div>
        </div>
      </div>
      <div className="living-index"><b ref={currentNumber} aria-hidden="true">01</b><span className="living-index-line" aria-hidden="true"><i ref={meter} /></span><span aria-hidden="true">06</span>
        <nav className="living-stage-jumps" aria-label="Jump to lifecycle stage">
          {chapters.map((chapter, idx) => (
            <a key={chapter.id} href={`#${chapter.id}`} aria-current={activeStage === idx ? "step" : undefined}
              title={`${chapterNumber(idx)} ${chapter.name}: ${chapter.marker}`}
              aria-label={`${chapterNumber(idx)} — ${chapter.name}: ${chapter.marker}`}>
              {chapterNumber(idx)}
            </a>
          ))}
        </nav>
        <span className="living-illustration-label" aria-hidden="true">Lifecycle illustration</span>
      </div>
      {interactive && motionChoice !== "animated" && <button type="button" className="living-ambient-toggle" aria-label={paused ? "Resume ambient motion" : "Pause ambient motion"}
        title={paused ? "Resume ambient motion" : "Pause ambient motion"} onClick={() => setPaused(value => !value)}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
      </button>}
    </div>

    <div className="living-story">
      <div className="living-intro living-wrap">
        <Poster index={0} hero />
        <div className="living-intro-content">
          <h1 id="living-title"><span className="premium-title-line"><span>From source</span></span>
            <span className="premium-title-line"><span>to service<em>.</em></span></span></h1>
          <p>Deploy GitHub repositories as Docker workloads. Trace every release on infrastructure you control.</p>
          <div className="living-hero-actions">
            <Link href="/auth/register" className="living-button" data-field-hover>Deploy a project <ArrowUpRight size={19} aria-hidden="true" /></Link>
            <a href="#connect" className="living-discover"><ArrowDown size={17} aria-hidden="true" />Follow a release</a>
          </div>
          {motionChoice && <div className="living-motion-choice" data-state={motionChoice}>
            <span>{motionChoice === "static" ? "Reduced motion is on in your browser/OS." : "3D scroll animation is active."}</span>
            <button type="button" onClick={() => changeMotionChoice.current?.(motionChoice === "static")}>
              {motionChoice === "static" ? "Enable scroll animation" : "Restore reduced motion"}
            </button>
            {motionChoice === "animated" && scene === "fallback" && <span role="status">3D graphics are unavailable in this browser.</span>}
          </div>}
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
