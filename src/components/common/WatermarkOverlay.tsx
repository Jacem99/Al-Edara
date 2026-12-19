import React from 'react';

export const WatermarkOverlay: React.FC = () => {
  return (
    <footer
      aria-label="علامة مائية"
      className="w-full py-4 pb-24 lg:pb-6 text-center select-none pointer-events-none"
    >
      <span className="inline-block text-xs sm:text-sm font-black tracking-[0.35em] uppercase text-slate-400/60 dark:text-slate-600/70">
        MK HOUSE
      </span>
    </footer>
  );
};
