import React, { useState, useEffect } from "react";
import { useLocation, Link } from "react-router-dom";
import {
  Budget,
  Photo,
  Picker,
  Notice,
  usePreview,
} from "../components/Controls";
import { api, connected, formData } from "../services/api";
function Compare({ photo, render, user, shade }) {
  const before = usePreview(photo),
    after = usePreview(render);
  const [view, set] = useState("Split"),
    [percent, move] = useState(50),
    [feedback, tell] = useState("");
  return (
    <div className="panel">
      <h3>Visual simulation</h3>
      <p>Actual product colour may look different.</p>
      <div className="flex flex-wrap gap-2 my-4">
        {["Original", "Applied", "Split", "Side by side"].map((v) => (
          <button
            key={v}
            className="chip"
            aria-pressed={view === v}
            onClick={() => set(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <div className={view === "Side by side" ? "flex" : "relative"}>
        {view !== "Applied" && (
          <img
            className={view === "Side by side" ? "w-1/2" : "w-full"}
            src={before}
            alt="Original"
          />
        )}
        {view !== "Original" && (
          <img
            alt="Applied"
            src={after}
            className={view === "Side by side" ? "w-1/2" : "w-full"}
            style={
              view === "Split"
                ? {
                    position: "absolute",
                    inset: 0,
                    clipPath: "inset(0 0 0 " + percent + "%)",
                  }
                : {}
            }
          />
        )}
      </div>
      {view === "Split" && (
        <input
          aria-label="Comparison position"
          type="range"
          value={percent}
          onChange={(e) => move(e.target.value)}
        />
      )}
      <a className="textBtn" download="ShadeSync-preview.png" href={after}>
        Download my preview
      </a>
      {user && (
        <button
          className="textBtn"
          onClick={async () => {
            if (confirm("Save this preview to your account?"))
              try {
                await api(
                  "/tryon/save",
                  "POST",
                  formData({ image: render, shadeId: shade, consent: true }),
                );
                tell("Preview saved.");
              } catch (e) {
                tell(e.message);
              }
          }}
        >
          Save to profile
        </button>
      )}
      <p role="status">{feedback}</p>
    </div>
  );
}
export function Results({ result }) {
  const [filters, filter] = useState({}),
    [sort, order] = useState("deltaE");
  const groups = ["withinBudget", "outsideBudget", "unknownPrice"];
  const all = groups.flatMap((k) => result[k] || []);
  const fields = ["brand", "undertone", "type", "finish"];
  return (
    <section>
      <h2>Your recommendations</h2>
      {result.analysis && (
        <div className="panel">
          <h3>Skin colour estimate</h3>
          {Object.entries(result.analysis).map(([k, v]) => (
            <p key={k}>
              {k} · {String(v)}
            </p>
          ))}
          <p>Lighting can affect the estimate. Confirm with a swatch.</p>
        </div>
      )}
      {result.source && <p>Original · {result.source}</p>}
      <div className="flex gap-3 flex-wrap">
        {fields.map((key) => (
          <label key={key} className="capitalize">
            {key}
            <select
              onChange={(e) => filter({ ...filters, [key]: e.target.value })}
            >
              <option value="">All</option>
              {[...new Set(all.map((x) => x[key]).filter(Boolean))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Sort by
          <select onChange={(e) => order(e.target.value)}>
            {Object.entries({
              deltaE: "Closest shade",
              pricePaise: "Lowest price",
              rank: "Highest compatibility",
              brand: "Brand name",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {groups.map((key, i) => {
        const rows = (result[key] || [])
          .filter((x) =>
            fields.every((k) => !filters[k] || filters[k] === x[k]),
          )
          .sort((a, b) =>
            sort === "brand"
              ? a.brand.localeCompare(b.brand)
              : a[sort] - b[sort],
          );
        if (i && !rows.length) return null;
        return (
          <div key={key} className="mt-6">
            <h3>{["Within budget", "Above budget", "Price unconfirmed"][i]}</h3>
            {!rows.length && (
              <p>No suitable shades within this budget and filters.</p>
            )}
            <div className="grid md:grid-cols-3 gap-4">
              {rows.map((x) => (
                <article className="panel" key={x.shadeId}>
                  {x.image && (
                    <img
                      className="h-40 object-contain"
                      alt={x.foundation}
                      src={x.image}
                    />
                  )}
                  <strong>
                    {!i &&
                      x.shadeId === result.bestShadeMatch &&
                      "Best shade match "}
                    {!i &&
                      x.shadeId === result.bestBudgetMatch &&
                      "Best budget-friendly match"}
                  </strong>
                  <h3>{x.brand}</h3>
                  <p>
                    {x.foundation} · {x.name} {x.code}
                  </p>
                  <p>
                    {x.pricePaise != null
                      ? "₹" + x.pricePaise / 100
                      : "Price unknown"}{" "}
                    · {x.size}
                  </p>
                  <details>
                    <summary>View details</summary>
                    {x.undertone} · {x.finish} · ΔE00 {x.deltaE} ·{" "}
                    {x.compatibility} · {x.checkedAt}
                  </details>
                  <Link
                    className="textBtn"
                    to="/try-on"
                    state={{
                      brand: x.brandId,
                      foundation: x.foundationId,
                      shade: x.shadeId,
                    }}
                  >
                    Try this shade
                  </Link>
                  {x.canBuy && x.offerId ? (
                    <a
                      className="btn"
                      href={
                        import.meta.env.VITE_API_BASE +
                        "/offers/" +
                        encodeURIComponent(x.offerId) +
                        "/buy"
                      }
                      rel="noreferrer"
                      target="_blank"
                    >
                      Buy now
                    </a>
                  ) : (
                    <p>Listing requires verification</p>
                  )}
                </article>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
export default function Studio({
  mode,
  user,
  photo,
  setPhoto,
  budget,
  setBudget,
}) {
  const convert = mode === "convert",
    tryOn = mode === "try-on";
  const [choice, choose] = useState(useLocation().state || {}),
    [consent, agree] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [result, show] = useState(null);
  useEffect(() => {
    show(null);
    fail("");
  }, [choice, photo, budget]);
  async function submit(e) {
    e.preventDefault();
    if (!connected || busy) return;
    wait(true);
    fail("");
    show(null);
    try {
      const maxBudgetPaise = Number(budget) * 100;
      if (convert)
        show(
          await api("/shades/convert", "POST", {
            sourceShadeId: choice.shade,
            maxBudgetPaise,
            includeSourceBrand: false,
          }),
        );
      else if (tryOn)
        show(
          await api(
            "/tryon/render",
            "POST",
            formData({ photo, shadeId: choice.shade, consent }),
          ),
        );
      else {
        const { uploadId } = await api(
          "/analysis/upload",
          "POST",
          formData({ photo, consent }),
        );
        show(
          await api("/analysis/analyze", "POST", { uploadId, maxBudgetPaise }),
        );
      }
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="wrap">
      <p className="eyebrow">ShadeSync studio</p>
      <h1>
        {convert
          ? "Shade Converter"
          : tryOn
            ? "Virtual Try-On Studio"
            : "Find My Shade"}
      </h1>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="split items-start">
          <div className="panel">
            {convert ? (
              <>
                <h3>Your current shade</h3>
                <Picker choice={choice} setChoice={choose} />
              </>
            ) : (
              <Photo
                photo={photo}
                setPhoto={(v) => {
                  setPhoto(v);
                  agree(false);
                }}
              />
            )}
          </div>
          <div className="panel">
            {tryOn ? (
              <Picker choice={choice} setChoice={choose} />
            ) : (
              <Budget budget={budget} setBudget={setBudget} />
            )}
            {!convert && (
              <label className="check">
                <input
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                I agree to temporary processing of this photo for{" "}
                {tryOn ? "a simulated preview" : "shade analysis"}.
              </label>
            )}
            <Notice>
              {convert
                ? "Conversion requires verified colour data."
                : "Local preview only. Photo processing is offline. Your image stays in this tab."}
            </Notice>
            <button
              className="btn"
              disabled={
                !connected ||
                (!convert && (!photo || !consent)) ||
                (mode !== "find" && !choice.shade)
              }
            >
              {busy
                ? "Working…"
                : convert
                  ? "Find equivalent shades"
                  : tryOn
                    ? "Apply shade"
                    : "Analyse my photo"}
            </button>
            {tryOn && (
              <button
                className="textBtn"
                type="button"
                onClick={() => {
                  choose({});
                  show(null);
                  agree(false);
                }}
              >
                Reset
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </fieldset>
      </form>
      {result &&
        (tryOn ? (
          <Compare
            photo={photo}
            render={result}
            user={user}
            shade={choice.shade}
          />
        ) : (
          <Results result={result} />
        ))}
    </section>
  );
}
