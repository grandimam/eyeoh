// The eyeoh mark: a moon sliced into bands, cut like clips on a timeline.
// Five bands from 48 px up, three below (docs/brand.md). Paths match
// assets/brand/*.svg.
const FULL =
  "M25.44 11H38.56A22 22 0 0 1 48.97 18H15.03A22 22 0 0 1 25.44 11ZM13.73 19.75H20.2A3.5 3.5 0 0 1 20.2 26.75H10.64A22 22 0 0 1 13.73 19.75ZM29.8 19.75H50.27A22 22 0 0 1 53.36 26.75H29.8A3.5 3.5 0 0 1 29.8 19.75ZM10.28 28.5H33A3.5 3.5 0 0 1 33 35.5H10.28A22 22 0 0 1 10.28 28.5ZM45 28.5H53.72A22 22 0 0 1 53.72 35.5H45A3.5 3.5 0 0 1 45 28.5ZM10.64 37.25H24.2A3.5 3.5 0 0 1 24.2 44.25H13.73A22 22 0 0 1 10.64 37.25ZM33.8 37.25H53.36A22 22 0 0 1 50.27 44.25H33.8A3.5 3.5 0 0 1 33.8 37.25ZM15.03 46H48.97A22 22 0 0 1 38.56 53H25.44A22 22 0 0 1 15.03 46Z"
const SMALL =
  "M25.29 10H38.71A23 23 0 0 1 52.95 22.5H11.05A23 23 0 0 1 25.29 10ZM9.87 25.75H28.25A6.25 6.25 0 0 1 28.25 38.25H9.87A23 23 0 0 1 9.87 25.75ZM45.75 25.75H54.13A23 23 0 0 1 54.13 38.25H45.75A6.25 6.25 0 0 1 45.75 25.75ZM11.05 41.5H52.95A23 23 0 0 1 38.71 54H25.29A23 23 0 0 1 11.05 41.5Z"

export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path fill="var(--color-sulfur)" d={size >= 48 ? FULL : SMALL} />
    </svg>
  )
}
