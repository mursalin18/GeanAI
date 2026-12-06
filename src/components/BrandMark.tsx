interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 28, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id="gean-prism-grad"
          x1="4"
          y1="4"
          x2="32"
          y2="32"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="52%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#9333EA" />
        </linearGradient>
        <linearGradient
          id="gean-prism-facet"
          x1="18"
          y1="5"
          x2="18"
          y2="31"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#E0E7FF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#818CF8" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill="url(#gean-prism-grad)" />
      <path
        d="M18 7.5L28 24.5L18 28.5L8 24.5L18 7.5Z"
        fill="url(#gean-prism-facet)"
      />
      <path
        d="M18 7.5L28 24.5L18 20.5V7.5Z"
        fill="#0B0F19"
        fillOpacity="0.22"
      />
      <path
        d="M18 20.5L28 24.5L18 28.5L8 24.5L18 20.5Z"
        fill="#FFFFFF"
        fillOpacity="0.34"
      />
    </svg>
  );
}
