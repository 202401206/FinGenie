import { useLayoutEffect, useRef } from "react";

export function Modal({
  id,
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
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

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
      <div className="fg-modal-body">{children}</div>
    </dialog>
  );
}
