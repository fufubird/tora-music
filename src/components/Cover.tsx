import { memo, useEffect, useState } from "react";
import { Music2 } from "lucide-react";
import {
  coverCache,
  loadCoverCache,
  makeCoverThumb,
  requestCover,
  saveCoverThumb,
} from "../lib/coverCache";

function Cover({
  path,
  hasCover,
  className,
}: {
  path: string;
  hasCover: boolean;
  className?: string;
}) {
  const [src, setSrc] = useState(() => (path ? coverCache.get(path) || "" : ""));
  useEffect(() => {
    setSrc(path ? coverCache.get(path) || "" : "");
    if (!path || !hasCover) return;
    let stop = false;
    let cancel: (() => void) | undefined;
    (async () => {
      if (coverCache.get(path)) return;
      const map = await loadCoverCache();
      if (stop) return;
      const hit = map.get(path);
      if (hit) {
        coverCache.set(path, hit);
        setSrc(hit);
        return;
      }
      let received = false;
      cancel = requestCover(path, (url) => {
        if (stop || received || !url) return;
        received = true;
        if (url.startsWith("data:image/")) {
          makeCoverThumb(url)
            .then((thumb) => {
              coverCache.set(path, thumb);
              void saveCoverThumb(path, thumb);
              if (!stop) setSrc(thumb);
            })
            .catch(() => {
              coverCache.set(path, url);
              if (!stop) setSrc(url);
            });
        } else {
          coverCache.set(path, url);
          if (!stop) setSrc(url);
        }
      });
    })();
    return () => {
      stop = true;
      if (cancel) cancel();
    };
  }, [path, hasCover]);
  if (src) return <img className={className} src={src} alt="" draggable={false} />;
  return (
    <span className={(className || "") + " cover-empty"}>
      <Music2 size={18} />
    </span>
  );
}

export default memo(Cover);
