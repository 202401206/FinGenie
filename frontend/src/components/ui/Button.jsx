/** Shared native button; accepts standard button attributes. */
export function Button({ children, type = "button", ...props }) {
  return (
    <button type={type} {...props}>
      {children}
    </button>
  );
}
