import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, connected } from "../services/api";
import { Budget, usePreview } from "../components/Controls";
import { Results } from "./Studio";
function SavedPreview({ row }) {
  const [image, set] = useState(null),
    [message, tell] = useState("");
  const url = usePreview(image);
  return (
    <>
      <p>
        Visual simulation · {row.coverage} coverage ·{" "}
        {new Date(row.createdAt).toLocaleDateString("en-IN")}
      </p>
      {url ? (
        <img className="preview" src={url} alt="Saved try-on" />
      ) : (
        <button
          className="textBtn"
          onClick={async () => {
            try {
              set(await api("/tryon/" + row.id));
            } catch (e) {
              tell(e.message);
            }
          }}
        >
          View preview
        </button>
      )}
      {message && <p role="alert">{message}</p>}
    </>
  );
}
function RefreshRun({ run }) {
  const [result, show] = useState(null),
    [message, tell] = useState(""),
    [busy, wait] = useState(false);
  async function refresh() {
    wait(true);
    tell("");
    show(null);
    try {
      show(await api("/recommendations/budget?runId=" + run.id));
    } catch (e) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div>
      <p>
        Original budget ₹{run.maxBudgetPaise / 100} · {run.ranked.length} saved
        comparisons
      </p>
      <button className="textBtn" disabled={busy} onClick={refresh}>
        {busy ? "Checking offers…" : "Refresh with my profile budget"}
      </button>
      {message && <p role="alert">{message}</p>}
      {result && <Results result={result} />}
    </div>
  );
}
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
          {x.ranked ? (
            <RefreshRun run={x} />
          ) : x.lab ? (
            <p>
              {x.depth} · {x.undertone} · Lab {x.lab.join(", ")}
            </p>
          ) : x.withinBudget ? (
            <Results result={x} />
          ) : path === "/tryon/history" ? (
            <SavedPreview row={x} />
          ) : (
            <p>{x.description || x.shadeName}</p>
          )}
          {(path.startsWith("/users/saved") || path.endsWith("/history")) && (
            <button
              className="textBtn"
              onClick={async () => {
                try {
                  if (
                    path === "/tryon/history" &&
                    !confirm("Permanently delete this preview?")
                  )
                    return;
                  if (
                    path === "/analysis/history" &&
                    !confirm("Delete this analysis and its recommendations?")
                  )
                    return;
                  await api(path + "/" + x.id, "DELETE");
                  set(rows.filter((row) => row.id !== x.id));
                  if (rows.length === 1) tell("Nothing saved yet.");
                } catch (e) {
                  tell(e.message);
                }
              }}
            >
              {path === "/tryon/history"
                ? "Delete preview"
                : path === "/analysis/history"
                  ? "Delete analysis"
                  : path === "/recommendations/history"
                    ? "Remove recommendation"
                    : "Remove"}
            </button>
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
          <Link className="textBtn" to="/find">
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

    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (profile) values.keepHistory = values.keepHistory === "on";
    if (register) values.maxBudgetPaise = +budget * 100;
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
      {profile && !user ? (
        <div className="panel">
          <h3>Keep your shades and previews together</h3>
          <p>
            Log in to see your saved shades, previews and previous analyses.
          </p>
          <Link className="btn" to="/login">
            Log in
          </Link>{" "}
          <Link className="textBtn" to="/register">
            Create account
          </Link>
        </div>
      ) : !connected ? (
        <div className="panel">
          <p>
            This is a design preview. To use accounts, open Start-ShadeSync.cmd
            from the project folder with Docker Desktop running.
          </p>
          <Link className="textBtn" to={register ? "/login" : "/register"}>
            {register ? "Log in" : "Create account"}
          </Link>
        </div>
      ) : (
        <form key={user?.id} className="panel" onSubmit={submit}>
          <fieldset>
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
                Password{register && " (at least 8 characters)"}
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
          {register && <Budget budget={budget} setBudget={setBudget} />}
          {profile && user && (
            <label className="check">
              <input
                type="checkbox"
                name="keepHistory"
                defaultChecked={user.keepHistory}
              />
              Keep future shade analysis and recommendation history
            </label>
          )}
          <button disabled={busy} className="btn">
            {busy
              ? "Please wait…"
              : profile
                ? "Save profile"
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
      )}
      {profile && user && (
        <>
          <h3>Saved foundations</h3>
          <Records path="/users/saved/foundations" />
          <h3>Previous analyses</h3>
          <Records path="/analysis/history" />
          <h3>Saved shades</h3>
          <Records path="/users/saved/shades" />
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
  shades:
    "foundationId name code undertone depth rgb lab protocol source verification",
  offers:
    "shadeId url asin pricePaise availability checkedAt evidence verification",
  mappings:
    "sourceShadeId targetShadeId deltaE compatibility source verification",
  feedback: "",
};
export function Admin({ user }) {
  const [kind, select] = useState("brands"),
    [id, pick] = useState(""),
    [list, set] = useState([]),
    [references, setReferences] = useState(null),
    [msg, tell] = useState(""),
    [rev, reload] = useState(0);
  const path = "/admin/" + kind;
  const options = {
    protocol: ["unknown", "D65-2"],
    verification: ["pending", "verified", "rejected"],
    availability: ["unknown", "in_stock", "out_of_stock"],
  };
  const hints = {
    rgb: "R,G,B",
    lab: "L,a,b",
    checkedAt: "UTC, e.g. 2026-01-15T12:00:00Z",
    url: "https://www.amazon.in/dp/ASIN",
    evidence: "Listing title, selected shade, size and price source",
  };
  const selected = list.find((x) => x.id === id);
  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    setReferences(null);
    async function load() {
      const [records, shades, products, brands] = await Promise.all([
        api(path),
        ...(["mappings", "offers"].includes(kind)
          ? ["shades", "foundations", "brands"].map((k) => api("/admin/" + k))
          : []),
      ]);
      if (!active) return;
      if (shades) {
        const brandNames = new Map(brands.map((b) => [b.id, b.name]));
        const lines = new Map(
          products.map((p) => [
            p.id,
            [brandNames.get(p.brandId), p.name, p.size].join(" · "),
          ]),
        );
        setReferences(
          new Map(
            shades.map((x) => [
              x.id,
              [
                lines.get(x.foundationId),
                x.name,
                x.code,
                x.protocol,
                x.verification,
              ].join(" · "),
            ]),
          ),
        );
      }
      set(records);
    }
    load().catch((e) => {
      if (active) tell(e.message);
    });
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
    if (kind === "offers") {
      fields.variantConfirmed = fields.variantConfirmed === "on";
      if (!fields.evidence) delete fields.evidence;
    }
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
      {id && (
        <p>
          Record ID · <code>{id}</code>
        </p>
      )}
      {kind === "feedback" ? (
        list.map((x) => (
          <p key={x.id}>
            {x.rating} · {x.description} · {x.status}
            {x.status === "new" && (
              <button
                className="textBtn"
                onClick={async () => {
                  try {
                    await api(path + "/" + x.id, "PATCH", {
                      status: "reviewed",
                    });
                    reload(rev + 1);
                  } catch (e) {
                    tell(e.message);
                  }
                }}
              >
                Mark reviewed
              </button>
            )}
          </p>
        ))
      ) : (
        <>
          {kind === "offers" && (
            <p className="notice">
              Use the Amazon India page for the exact shade and size. Enter the
              pack price in paise and the time you checked stock in UTC.
              Verification expires after 24 hours.
            </p>
          )}
          {kind === "mappings" && (
            <p className="notice">
              Choose two shades and record the source of your comparison. Review
              both D65-2 measurements before marking the pair verified. A review
              does not guarantee a match on skin.
            </p>
          )}
          <label>
            Record
            <select value={id} onChange={(e) => pick(e.target.value)}>
              <option value="">Add new</option>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {kind === "offers" && references
                    ? [x.asin, x.verification, references.get(x.shadeId)].join(
                        " · ",
                      )
                    : kind === "mappings" && references
                      ? [
                          x.verification,
                          references.get(x.sourceShadeId),
                          references.get(x.targetShadeId),
                        ].join(" ↔ ")
                      : x.name
                        ? x.name + " · " + x.id
                        : x.id}
                </option>
              ))}
            </select>
          </label>
          <form key={kind + id + rev} className="panel" onSubmit={save}>
            {resources[kind].split(" ").map((k) => (
              <label key={k}>
                {k}
                {(kind === "offers" && k === "shadeId") ||
                (kind === "mappings" && k.endsWith("ShadeId")) ? (
                  <select
                    key={String(!!references)}
                    name={k}
                    required
                    defaultValue={selected?.[k] || ""}
                  >
                    <option value="">Choose a shade</option>
                    {references &&
                      Array.from(references, ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                  </select>
                ) : options[k] ? (
                  <select name={k} defaultValue={selected?.[k]}>
                    {options[k].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    placeholder={hints[k]}
                    name={k}
                    required={k !== "asin" && k !== "evidence"}
                    type={
                      ["url", "image", "logo", "website"].includes(k)
                        ? "url"
                        : "text"
                    }
                    defaultValue={selected?.[k]}
                  />
                )}
              </label>
            ))}
            {kind === "offers" && (
              <label className="check">
                <input name="variantConfirmed" type="checkbox" />I checked the
                exact brand, foundation, shade, size, price and availability on
                this listing.
              </label>
            )}
            <button className="btn">Save record</button>
          </form>
        </>
      )}
      <p role="status">{msg}</p>
    </section>
  );
}
