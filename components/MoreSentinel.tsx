import { useEffect, useEffectEvent, useRef } from "react";
import type { Phase } from "./useStreams";

type Props = {
  visible: boolean;
  status: string;
  // True when another language page could be loaded right now.
  armed: boolean;
  phase: Phase;
  onMore: () => void;
};

// The strip under the table that loads more languages as it nears the viewport.
export function MoreSentinel({ visible, status, armed, phase, onMore }: Props) {
  const node = useRef<HTMLDivElement>(null);
  const loadIfNear = useEffectEvent(() => {
    if (armed && node.current && node.current.getBoundingClientRect().top <= window.innerHeight + 300) onMore();
  });
  const onIntersect = useEffectEvent(() => {
    if (armed) onMore();
  });

  useEffect(() => {
    const target = node.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onIntersect();
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(target);
    // The observer only fires when the strip enters the margin, so also check while scrolling.
    let scrollTimer: number | undefined;
    const onScroll = () => {
      if (scrollTimer !== undefined) return;
      scrollTimer = window.setTimeout(() => {
        scrollTimer = undefined;
        loadIfNear();
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(scrollTimer);
    };
  }, []);

  // If the strip is still on screen once a page has loaded, keep filling the viewport.
  useEffect(() => {
    if (phase !== "done") return;
    const timer = window.setTimeout(loadIfNear, 300);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <div className="more-sentinel" id="more-sentinel" ref={node} hidden={!visible}>
      <p className="muted" id="more-status" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
