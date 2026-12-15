export default function Buttons({ text, color, className, type = 'button', ...props }) {
  return (
    <button {...props} type={type} style={{ backgroundColor: color }} className={className}>
      {text}
      </button>
  )
}


