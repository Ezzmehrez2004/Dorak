import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { post } from "../api/api.js";
import { LoadingState } from "../components/States.jsx";
import { useAuth } from "../context/AuthContext.jsx";

/*
 * Route "/open?t=": where a guest's home screen icon starts on iPhone. Signs
 * the same guest in, once, then shows their turn. Later openings find the
 * session already there, or an expired link, and go to the right page.
 */
export default function OpenPage() {
  const [params] = useSearchParams();
  const { user, loading, refreshUser } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  useEffect(() => {
    if (loading || started.current) return;
    started.current = true;
    if (user) {
      navigate(user.role === "owner" ? "/dashboard" : "/my-turn", { replace: true });
      return;
    }
    post("/api/auth/handoff", { token: params.get("t") })
      .then(refreshUser)
      .then(() => navigate("/my-turn", { replace: true }))
      .catch(() => navigate("/", { replace: true }));
  }, [loading, user, params, navigate, refreshUser]);
  return <div className="container dk-page"><LoadingState /></div>;
}
