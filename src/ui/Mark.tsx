// The mark: jove's, Jupiter with its cloud bands cut as slits like a
// synthwave sun (the same paths as jove's Logo, and assets/brand/*.svg).
// Drawn in the text colour. At 24 px and below the thin slits blur, so the
// small version cuts two thicker ones.
const FULL = "M5.02 16.4A10 10 0 0 1 24.98 16.4ZM5.02 17.6H24.98A10 10 0 0 1 24.66 19.6H5.34A10 10 0 0 1 5.02 17.6ZM5.92 21.2H24.08A10 10 0 0 1 23 23H7A10 10 0 0 1 5.92 21.2ZM20.86 25.1A10 10 0 0 1 9.14 25.1Z"
const SMALL = "M4.5 17.2A10.5 10.5 0 1 1 25.5 17.2ZM4.73 19.2H25.27A10.5 10.5 0 0 1 24.23 22H5.77A10.5 10.5 0 0 1 4.73 19.2ZM22.24 24.6A10.5 10.5 0 0 1 7.76 24.6Z"

export function Mark({ size = 18, color = "var(--color-fg)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="-1 1 32 32" aria-hidden="true">
      <path fill={color} d={size > 24 ? FULL : SMALL} />
    </svg>
  )
}
