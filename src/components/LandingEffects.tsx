import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  animate,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'framer-motion';

/**
 * Smoothly rolls a number up when scrolled into view (once).
 */
export function CountUpNumber({
  to,
  prefix = '',
  suffix = '',
  duration = 1.1,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(ref, { once: true, margin: '-60px' });
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (!isInView) return;
    const controls = animate(0, to, {
      duration,
      ease: [0.19, 1, 0.22, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [isInView, to, duration]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {display}
      {suffix}
    </span>
  );
}

/**
 * Tactile 3D pointer-tilt card using GPU-only transform springs.
 */
export function TiltCard({
  children,
  className = '',
  maxTilt = 7,
}: {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rotateX = useSpring(rawY, { stiffness: 260, damping: 24 });
  const rotateY = useSpring(rawX, { stiffness: 260, damping: 24 });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rawX.set(px * maxTilt * 2);
    rawY.set(-py * maxTilt * 2);
  };

  const handleLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        rotateX,
        rotateY,
        transformPerspective: 900,
        transformStyle: 'preserve-3d',
      }}
      whileHover={{ y: -6 }}
      transition={{ type: 'spring', stiffness: 320, damping: 26 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Interactive cursor-tracking warm ember spotlight background.
 */
export function SpotlightSection({
  children,
  className = '',
  glowColor = 'rgba(194, 65, 12, 0.16)',
  radius = 460,
}: {
  children: ReactNode;
  className?: string;
  glowColor?: string;
  radius?: number;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const mouseX = useMotionValue(-999);
  const mouseY = useMotionValue(-999);
  const smoothX = useSpring(mouseX, { stiffness: 180, damping: 26 });
  const smoothY = useSpring(mouseY, { stiffness: 180, damping: 26 });
  const bg = useMotionTemplate`radial-gradient(${radius}px circle at ${smoothX}px ${smoothY}px, ${glowColor}, transparent 72%)`;

  const handleMove = (e: MouseEvent<HTMLElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  };

  return (
    <section
      ref={ref}
      onMouseMove={handleMove}
      className={`relative overflow-hidden ${className}`}
    >
      <motion.div
        aria-hidden="true"
        style={{ background: bg }}
        className="pointer-events-none absolute inset-0"
      />
      <div className="relative z-10">{children}</div>
    </section>
  );
}
