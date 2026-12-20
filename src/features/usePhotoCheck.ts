import { useEffect, useState } from "react";
import { checkPhoto, type PhotoChecked } from "@/services/http";
import { demo } from "@/hooks/useGrievances";
import type { usePhoto } from "@/features/PhotoField";

type State =
  | { status: "none" }
  | { status: "checking" }
  | { status: "ok"; result: PhotoChecked }
  | { status: "blocked"; message: string };

/**
 * Every photo goes through the server's authenticity gate as soon as it is chosen:
 * AI-generated, cropped or tiny images are refused before any report can use them.
 * The original file is sent (when it fits) so its own data can be read.
 */
export function usePhotoCheck(photo: ReturnType<typeof usePhoto>): State {
  const [state, setState] = useState<State>({ status: "none" });
  useEffect(() => {
    const { file, src } = photo;
    if (demo || !file || !src) {
      setState({ status: "none" });
      return;
    }
    let cancelled = false;
    setState({ status: "checking" });
    (async () => {
      try {
        const body =
          file.size <= 5 * 1024 * 1024 ? file : await (await fetch(src)).blob();
        const result = await checkPhoto(body);
        if (!cancelled) setState({ status: "ok", result });
      } catch (e) {
        if (!cancelled)
          setState({
            status: "blocked",
            message:
              e instanceof Error ? e.message : "This photo can't be used.",
          });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [photo.file, photo.src]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
