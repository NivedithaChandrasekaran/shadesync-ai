import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  useLocation,
} from "react-router-dom";
import { UserRound, Menu, X, ArrowUpRight } from "lucide-react";
import { api, connected } from "./services/api";
import Home from "./pages/Home";
import Studio from "./pages/Studio";
import { Account, Admin, History } from "./pages/Account";
import "./styles.css";
const links = [
  ["/", "Home"],
  ["/find", "Find My Shade"],
  ["/convert", "Shade Converter"],
  ["/try-on", "Virtual Try-On"],
  ["/recommendations", "My Recommendations"],
  ["/profile", "My Profile"],
];
function Logo() {
  return (
    <Link to="/" className="logo">
      <span aria-hidden="true" className="mark" />
      ShadeSync <small>AI</small>
    </Link>
  );
}
function App() {
  const { pathname } = useLocation();
  const [open, toggle] = useState(false),
    [user, setUser] = useState(null),
    [photo, setPhoto] = useState(null),
    [budget, setBudget] = useState(() => sessionStorage.budget || ""),
    [error, setError] = useState(""),
    [sessionAttempt, retry] = useState(0),
    [loading, setLoading] = useState(connected);
  useEffect(() => {
    toggle(false);
    window.scrollTo(0, 0);
    document.title =
      (links.find((l) => l[0] === pathname)?.[1] || "Studio") +
      " | ShadeSync AI";
  }, [pathname]);
  useEffect(() => {
    if (connected) {
      setLoading(true);
      setError("");
      api("/auth/session")
        .then((u) => {
          setUser(u);
          if (u?.maxBudgetPaise) setBudget(String(u.maxBudgetPaise / 100));
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }
  }, [sessionAttempt]);
  useEffect(() => {
    sessionStorage.budget = budget;
  }, [budget]);
  const props = { user, setUser, photo, setPhoto, budget, setBudget };
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <Logo />
          <nav className={open ? "open" : ""} aria-label="Main">
            {links.map(([to, name]) => (
              <NavLink key={to} to={to} onClick={() => toggle(false)}>
                {name}
              </NavLink>
            ))}
            {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
          </nav>
          <div className="flex items-center gap-3">
            <Link className="btn login" to={user ? "/profile" : "/login"}>
              <UserRound size={16} />
              {user ? "Profile" : "Log in"}
            </Link>
            <button
              className="menu"
              aria-label="Toggle menu"
              aria-expanded={open}
              onClick={() => toggle(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="textBtn" onClick={() => retry(sessionAttempt + 1)}>
            Retry connection
          </button>
        </p>
      )}
      <main>
        {loading ? (
          <p className="wrap" role="status">
            Loading account…
          </p>
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            {["find", "convert", "try-on"].map((mode) => (
              <Route
                key={mode}
                path={"/" + mode}
                element={<Studio key={mode} mode={mode} {...props} />}
              />
            ))}
            {["login", "register", "profile"].map((mode) => (
              <Route
                key={mode}
                path={"/" + mode}
                element={<Account mode={mode} key={mode} {...props} />}
              />
            ))}
            <Route path="/recommendations" element={<History user={user} />} />
            <Route path="/admin" element={<Admin user={user} />} />
            <Route
              path="*"
              element={
                <section className="wrap">
                  <h1>Page not found</h1>
                  <Link className="btn" to="/">
                    Go home
                  </Link>
                </section>
              }
            />
          </Routes>
        )}
      </main>
      <footer>
        <div className="wrap flex flex-wrap items-center justify-between gap-5">
          <Logo />
          <Link to="/find">Find My Shade</Link>
          <Link to="/convert">Shade Converter</Link>
          <Link to="/try-on">Try-On Studio</Link>
          <a
            href="https://github.com/NivedithaChandrasekaran/shadesync-ai/issues"
            target="_blank"
            rel="noreferrer"
          >
            Project support <ArrowUpRight size={14} className="inline" />
          </a>
        </div>
      </footer>
    </>
  );
}
const Router = location.protocol === "file:" ? HashRouter : BrowserRouter;
createRoot(document.getElementById("root")).render(
  <Router>
    <App />
  </Router>,
);
