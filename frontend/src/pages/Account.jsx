import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, connected } from "../services/api";
import { Notice, Budget } from "../components/Controls";
import { Results } from "./Studio";
function Records({ path }) {
  const [rows, set] = useState([]),
    [msg, tell] = useState("Loading…");
  useEffect(() => {
    let current = true;
    api(path)
      .then((data) => {
        if (current) {
          set(data);
          tell(data.length ? "" : "Nothing saved yet.");
        }
      })
      .catch((e) => tell(e.message));
    return () => {
      current = false;
    };
  }, [path]);
  return (
    <>
      {msg && <p role="status">{msg}</p>}
      {rows.map((x) => (
        <details key={x.id}>
          <summary>{x.name || x.createdAt}</summary>
          {x.withinBudget ? (
            <Results result={x} />
          ) : x.previewUrl ? (
            <img className="preview" src={x.previewUrl} alt="Saved try-on" />
          ) : (
            <p>{x.description || x.shadeName}</p>
          )}
        </details>
      ))}
    </>
  );
}
export function History({ user }) {
  return (
    <section className="wrap">
      <h1>My Recommendations</h1>
      {user ? (
        <Records path="/recommendations/history" />
      ) : (
        <div className="panel">
          <h3>Keep your matches together</h3>
          <p>
            Log in to revisit previous searches. You can still prepare your
            budget as a guest.
          </p>
          <Link className="btn" to="/login">
            Log in
          </Link>{" "}
          <Link className="textBtn" to="/profile">
            Set budget
          </Link>
        </div>
      )}
    </section>
  );
}
export function Account({ mode, user, setUser, setPhoto, budget, setBudget }) {
  const profile = mode === "profile",
    register = mode === "register",
    go = useNavigate();
  const [msg, tell] = useState(""),
    [busy, wait] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (profile && !user) {
      tell("Budget saved for this tab.");
      return;
    }
    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (mode !== "login") values.maxBudgetPaise = +budget * 100;
    wait(true);
    try {
      const u = await api(
        profile ? "/users/profile" : "/auth/" + mode,
        profile ? "PUT" : "POST",
        values,
      );
      setUser(u);
      if (u.maxBudgetPaise) setBudget(String(u.maxBudgetPaise / 100));
      if (profile) tell("Profile updated.");
      else go("/profile");
    } catch (err) {
      tell(err.message);
    } finally {
      wait(false);
    }
  }
  async function exit(remove) {
    if (
      remove &&
      !confirm("Permanently delete your account, history and saved previews?")
    )
      return;
    try {
      await api(
        remove ? "/users/profile" : "/auth/logout",
        remove ? "DELETE" : "POST",
      );
      setUser(null);
      setPhoto(null);
      setBudget("");
      go("/");
    } catch (e) {
      tell(e.message);
    }
  }
  return (
    <section className="wrap narrow">
      <h1>
        {profile ? "My Profile" : register ? "Create account" : "Welcome back"}
      </h1>
      <form key={user?.id} className="panel" onSubmit={submit}>
        {profile && !user ? (
          <p>
            Guest preferences apply to this tab.{" "}
            <Link className="textBtn" to="/login">
              Log in
            </Link>
          </p>
        ) : (
          <fieldset disabled={!connected}>
            {mode !== "login" && (
              <label>
                Name
                <input
                  name="name"
                  required
                  defaultValue={user?.name}
                  autoComplete="name"
                />
              </label>
            )}
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                defaultValue={user?.email}
                autoComplete="email"
              />
            </label>
            {!profile && (
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  required
                  minLength={register ? 8 : 1}
                  autoComplete={register ? "new-password" : "current-password"}
                />
              </label>
            )}
          </fieldset>
        )}
        {mode !== "login" && <Budget budget={budget} setBudget={setBudget} />}
        {!profile && (
          <Notice>
            Account services are offline. Sign-in and registration will open
            when connected.
          </Notice>
        )}
        <button disabled={busy || (!profile && !connected)} className="btn">
          {profile
            ? user
              ? "Save profile"
              : "Save budget"
            : register
              ? "Register"
              : "Log in"}
        </button>
        {!profile && (
          <Link className="textBtn" to={register ? "/login" : "/register"}>
            {register ? "Log in" : "Create account"}
          </Link>
        )}
        <p role="status">{msg}</p>
      </form>
      {profile && user && (
        <>
          <h3>Saved foundations</h3>
          <Records path="/users/saved/foundations" />
          <h3>Saved previews</h3>
          <Records path="/tryon/history" />
          <button className="textBtn" onClick={() => exit(false)}>
            Log out
          </button>
          <button className="textBtn" onClick={() => exit(true)}>
            Delete account
          </button>
        </>
      )}
    </section>
  );
}
const resources = {
  brands: "name logo description country website",
  foundations:
    "brandId name formula type finish coverage size pricePaise image",
  shades: "foundationId name code undertone depth rgb lab source verification",
  offers: "shadeId url asin pricePaise availability checkedAt verification",
  mappings:
    "sourceShadeId targetShadeId deltaE compatibility source verification",
  feedback: "",
};
export function Admin({ user }) {
  const [kind, select] = useState("brands"),
    [id, pick] = useState(""),
    [list, set] = useState([]),
    [msg, tell] = useState(""),
    [rev, reload] = useState(0);
  const path = "/admin/" + kind;
  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    api(path)
      .then((data) => {
        if (active) set(data);
      })
      .catch((e) => tell(e.message));
    return () => {
      active = false;
    };
  }, [user, path, rev]);
  if (user?.role !== "admin")
    return (
      <section className="wrap">
        <h1>Administrator access required</h1>
        <Link to="/login">Log in</Link>
      </section>
    );
  async function save(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(path + (id ? "/" + id : ""), id ? "PUT" : "POST", fields);
      tell("Saved.");
      pick("");
      reload(rev + 1);
    } catch (e) {
      tell(e.message);
    }
  }
  return (
    <section className="wrap narrow">
      <h1>Catalogue admin</h1>
      <label>
        Manage
        <select
          value={kind}
          onChange={(e) => {
            select(e.target.value);
            pick("");
            set([]);
            tell("");
          }}
        >
          {Object.keys(resources).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {kind === "feedback" ? (
        list.map((x) => (
          <p key={x.id}>
            {x.rating} · {x.description}
          </p>
        ))
      ) : (
        <>
          <label>
            Record
            <select value={id} onChange={(e) => pick(e.target.value)}>
              <option value="">Add new</option>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name || x.id}
                </option>
              ))}
            </select>
          </label>
          <form key={kind + id + rev} className="panel" onSubmit={save}>
            {resources[kind].split(" ").map((k) => (
              <label key={k}>
                {k}
                <input
                  name={k}
                  required={k !== "asin"}
                  type={
                    ["url", "image", "logo", "website"].includes(k)
                      ? "url"
                      : "text"
                  }
                  defaultValue={list.find((x) => x.id === id)?.[k]}
                />
              </label>
            ))}
            <button className="btn">Save record</button>
          </form>
        </>
      )}
      <p role="status">{msg}</p>
    </section>
  );
}
