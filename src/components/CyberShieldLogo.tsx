import { motion } from 'framer-motion';

export function CyberShieldEmblem({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M18 3L5.5 8.2V17.4C5.5 25.1 10.8 31.6 18 33.8C25.2 31.6 30.5 25.1 30.5 17.4V8.2L18 3Z"
        fill="#0D172C"
        stroke="#22D3EE"
        strokeWidth="1.6"
      />
      <path
        d="M18 8.2L10 11.6V17.3C10 22.4 13.4 26.8 18 28.4C22.6 26.8 26 22.4 26 17.3V11.6L18 8.2Z"
        fill="rgba(37, 99, 235, 0.25)"
        stroke="#3B82F6"
        strokeWidth="1.2"
      />
      <path
        d="M13.6 18.2L16.5 21.1L22.6 14.8"
        stroke="#10B981"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AnimatedShieldCore() {
  return (
    <div className="relative flex items-center justify-center w-24 h-24">
      <motion.div
        className="absolute inset-0 rounded-full border border-cyan-400/25"
        animate={{ scale: [1, 1.08, 1], opacity: [0.4, 0.75, 0.4] }}
        transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute inset-3 rounded-full border border-blue-500/30"
        animate={{ rotate: 360 }}
        transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
      />
      <CyberShieldEmblem size={44} />
    </div>
  );
}
