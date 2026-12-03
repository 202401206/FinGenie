import { Suspense } from "react";

export function RouteContent({ children }) {
  return (
    <Suspense
      fallback={
        <p className="fg-route-loading" role="status">
          Loading page…
        </p>
      }
    >
      {children}
    </Suspense>
  );
}
