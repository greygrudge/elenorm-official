/**
 * Tracks browser connectivity. SSR-safe: assumes online until hydration so the
 * server HTML never renders an offline state that the client immediately undoes.
 */
import { useEffect, useState } from "react";

export function useOnlineStatus(): { online: boolean; wasOffline: boolean } {
  const [online, setOnline] = useState(true);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    const sync = () => {
      const next = navigator.onLine;
      setOnline((prev) => {
        if (!next) setWasOffline(true);
        return next === prev ? prev : next;
      });
    };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return { online, wasOffline };
}
