import { useEffect, useState } from "react";

/** Horloge alignée sur les multiples de `interval` : les secondes ne dérivent ni ne sautent. */
export default function useNow(interval = 1000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let timer;
    function tick() {
      setNow(Date.now());
      timer = window.setTimeout(tick, interval - (Date.now() % interval));
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [interval]);

  return now;
}
