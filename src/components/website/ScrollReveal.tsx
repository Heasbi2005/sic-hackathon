import React from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';

export type RevealVariant = 'fade-up' | 'fade-down' | 'fade-start' | 'fade-end' | 'scale-in';

const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;

function getHiddenState(variant: RevealVariant) {
  switch (variant) {
    case 'fade-down':
      return { opacity: 0, y: -24 };
    case 'fade-start':
      return { opacity: 0, x: -24 };
    case 'fade-end':
      return { opacity: 0, x: 24 };
    case 'scale-in':
      return { opacity: 0, scale: 0.96, y: 16 };
    case 'fade-up':
    default:
      return { opacity: 0, y: 24 };
  }
}

export interface ScrollRevealProps {
  children: React.ReactNode;
  variant?: RevealVariant;
  delay?: number;
  duration?: number;
  className?: string;
  immediate?: boolean;
}

/**
 * Smooth viewport-triggered reveal wrapper for homepage sections and blocks.
 * Honors `prefers-reduced-motion` by rendering content without motion when requested.
 */
export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  variant = 'fade-up',
  delay = 0,
  duration = 0.55,
  className = '',
  immediate = false,
}) => {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  const hidden = getHiddenState(variant);
  const visible = { opacity: 1, x: 0, y: 0, scale: 1 };

  if (immediate) {
    return (
      <motion.div
        initial={hidden}
        animate={visible}
        transition={{ duration, delay, ease: EASE_SMOOTH }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={hidden}
      whileInView={visible}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration, delay, ease: EASE_SMOOTH }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

const staggerContainerVariants: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.07,
      delayChildren: 0.05,
    },
  },
};

const staggerItemVariants: Variants = {
  hidden: { opacity: 0, y: 18 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.45,
      ease: EASE_SMOOTH,
    },
  },
};

export interface ScrollStaggerProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Staggers direct `ScrollStaggerItem` children smoothly when entering the viewport.
 */
export const ScrollStagger: React.FC<ScrollStaggerProps> = ({ children, className = '' }) => {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={staggerContainerVariants}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.12 }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const ScrollStaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div variants={staggerItemVariants} className={className}>
      {children}
    </motion.div>
  );
};
