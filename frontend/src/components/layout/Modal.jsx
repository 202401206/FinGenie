import { useLayoutEffect, useRef } from "react";

export function Modal({
  id,
  open = true,
  initialFocus,
  className,
  label,
  labelledBy,
  role,
  onDismiss,
  children,
}) {
  const dialogRef = useRef(null);
  const backdropPointer = useRef(false);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement;
    dialog.showModal();
    initialFocus?.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, initialFocus]);

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className={`fg-modal ${className}`}
      role={role}
      aria-label={label}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onPointerDown={(event) => {
        backdropPointer.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPointer.current && event.target === event.currentTarget)
          onDismiss();
        backdropPointer.current = false;
      }}
    >
      <div className="fg-modal-body">{open ? children : null}</div>
    </dialog>
  );
}
