export default function Skeleton({ children, variant = 'value' }) {
  return (
    <span className={`skeleton skeleton-${variant}`}>
      <span className="visually-hidden">{children}</span>
    </span>
  )
}
