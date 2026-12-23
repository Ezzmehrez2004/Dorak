import { Navigate, useLocation } from "react-router-dom";
import { afterLoginPath, homeFor, justLoggedOut, useAuth } from "../context/AuthContext.jsx";
import { ErrorState, LoadingState } from "./States.jsx";

/*
 * Route guards. Logged-out visitors go to /login (and come back afterwards);
 * the wrong kind of account goes to its own home page.
 */
export default function RequireAuth({ role, children }) {
  const { user, loading, authError, recheck } = useAuth();
  const location = useLocation();
  if (loading) return <div className="container dk-page"><LoadingState /></div>;
  // Server unreachable: offer a retry instead of logging the user out.
  if (authError) return <div className="container dk-page"><ErrorState error={authError} onRetry={recheck} /></div>;
  if (!user) return <Navigate to="/login" replace state={justLoggedOut() ? null : { from: location.pathname }} />;
  if (role && user.role !== role) return <Navigate to={homeFor(user)} replace />;
  return children;
}

// For /login and /signup: someone already logged in goes to their home page.
// A guest may still open both: to make an account, or to log in to one.
export function PublicOnly({ allowGuest = false, children }) {
  const { user, loading } = useAuth();
  const { state } = useLocation();
  if (loading) return <div className="container dk-page"><LoadingState /></div>;
  if (user && !(allowGuest && user.guest)) return <Navigate to={afterLoginPath(user, state?.from)} replace />;
  return children;
}
