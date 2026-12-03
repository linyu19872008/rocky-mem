import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/** Open an entry as a global drawer while keeping the current page mounted. */
export function useOpenEntry() {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(
    (uid: string) => {
      navigate(`/m/${encodeURIComponent(uid)}`, { state: { background: location } });
    },
    [navigate, location],
  );
}
