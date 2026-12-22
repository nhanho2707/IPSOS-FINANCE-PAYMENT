import { useEffect } from "react";
import { useBlocker } from "react-router-dom";

// Asks before a page with unsaved changes is left: by a link (one to the same page starts it over too), the back
// button, closing the tab or reloading. The sign-in page is let through: when the session has ended nothing can be
// saved any more.
export function useUnsavedChanges(hasChanges: boolean) {
    const blocker = useBlocker(({ nextLocation }) => hasChanges && nextLocation.pathname !== "/login");

    useEffect(() => {
        if (!hasChanges) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [hasChanges]);

    return {
        asking: blocker.state === "blocked",
        stay: () => blocker.reset?.(),
        leave: () => blocker.proceed?.(),
    };
}
