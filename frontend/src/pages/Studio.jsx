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
const matching = import.meta.env.VITE_MATCHING_ENABLED === "true";
function Compare({ photo, render, user, shade, pinned, pin, budget }) {
  const before = usePreview(photo),
    after = usePreview(render.blob),
    reference = usePreview(pinned?.blob);
  const [view, set] = useState("Split"),
    [percent, move] = useState(50),
    [saving, saveBusy] = useState(false),
    [feedback, tell] = useState("");
  return (
    <div className="panel">
      <h3>Visual simulation</h3>
      <p>
        <strong>{render.label}</strong>
      </p>
      <p>
        Actual product colour and coverage may differ. Each preview starts from
        your original photo.
      </p>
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
      {(view === "Side by side" || view === "Split") && (
        <div className="flex justify-between text-sm mb-2">
          <span>Original</span>
          <span>Simulation</span>
        </div>
      )}
      <div
        className={view === "Side by side" ? "flex items-start" : "relative"}
      >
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
                    height: "100%",
                    clipPath: "inset(0 0 0 " + percent + "%)",
                  }
                : {}
            }
          />
        )}
        {view === "Split" && (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 border-l-2 border-white shadow-sm pointer-events-none"
            style={{ left: percent + "%" }}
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
      {pinned && pinned !== render && (
        <div className="grid grid-cols-2 gap-2 my-4">
          <figure>
            <img src={reference} alt="Pinned shade" />
            <figcaption>{pinned.label}</figcaption>
          </figure>
          <figure>
            <img src={after} alt="Current shade" />
            <figcaption>{render.label}</figcaption>
          </figure>
        </div>
      )}
      <button className="textBtn" onClick={() => pin(pinned ? null : render)}>
        {pinned ? "Unpin shade" : "Pin shade to compare"}
      </button>
      {pinned === render && (
        <p role="status">
          Choose another shade or coverage level and apply it to compare both
          previews.
        </p>
      )}
      <a
        className="textBtn"
        download="ShadeSync-simulation.png"
        href={after}
        onClick={(e) => {
          if (!confirm("Download the simulated preview to this device?"))
            e.preventDefault();
        }}
      >
        Download my preview
      </a>
      {user && render.receipt && (
        <button
          disabled={saving || feedback === "Preview saved."}
          className="textBtn"
          onClick={async () => {
            if (
              confirm(
                "Save this simulated image privately in your account until you delete it?",
              )
            )
              try {
                saveBusy(true);
                await api(
                  "/tryon/save",
                  "POST",
                  formData({
                    image: render.blob,
                    receipt: render.receipt,
                    shadeId: shade,
                    consent: true,
                  }),
                );
                tell("Preview saved.");
              } catch (e) {
                tell(e.message);
              } finally {
                saveBusy(false);
              }
          }}
        >
          Save to profile
        </button>
      )}
      <p role="status">{feedback}</p>
      <Selection key={shade} shade={shade} user={user} budget={budget} />
    </div>
  );
}
function Swatch({ rgb }) {
  if (!rgb?.length) return null;
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full size-12 border border-black/10"
      style={{ backgroundColor: "rgb(" + rgb.join(",") + ")" }}
    />
  );
}
const evidenceLabels = {
  reviewed: "Reviewed mapping",
  calculated: "Calculated comparison",
  conflict: "Mapping conflicts with measurements. Review needed.",
};
const rupees = (paise) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
  }).format(paise / 100);
const statusText = {
  reference: "Digital reference · No purchase link",
  out_of_stock: "Out of stock",
  unknown: "Stock unconfirmed",
  stale: "Price check expired",
  unverified: "Exact Amazon listing needs verification",
};
function Purchase({ offer }) {
  return offer.canBuy && offer.offerId ? (
    <a
      className="btn"
      href={
        import.meta.env.VITE_API_BASE +
        "/offers/" +
        encodeURIComponent(offer.offerId) +
        "/buy?v=" +
        offer.offerVersion
      }
      rel="noreferrer"
      target="_blank"
    >
      Buy now on Amazon India
    </a>
  ) : (
    <p>{statusText[offer.offerStatus] || statusText.unverified}</p>
  );
}
function Selection({ shade, user, budget }) {
  const [offer, set] = useState(null),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    fail("");
    api("/shades/" + shade + "/offer")
      .then((data) => {
        if (current) set(data);
      })
      .catch((e) => {
        if (current) fail(e.message);
      });
    return () => {
      current = false;
    };
  }, [shade, attempt]);
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <button className="textBtn" onClick={() => retry(attempt + 1)}>
          Retry listing
        </button>
      </div>
    );
  if (!offer) return <p role="status">Checking this shade’s listing…</p>;
  const excess = offer.pricePaise - Number(budget) * 100;
  return (
    <div className="mt-4">
      {offer.canBuy && (
        <>
          <p>
            <strong>{rupees(offer.pricePaise)}</strong> · {offer.size}{" "}
            {budget && excess > 0 && " · " + rupees(excess) + " above budget"}
          </p>
          <p>
            Checked {new Date(offer.checkedAt).toLocaleString("en-IN")}. Confirm
            the selected shade and price on Amazon.
          </p>
        </>
      )}
      <Purchase offer={offer} />
      {user && <MatchFeedback offer={offer} />}
    </div>
  );
}
function MatchFeedback({ offer }) {
  const [sent, finish] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function submit(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    wait(true);
    fail("");
    try {
      await api("/feedback", "POST", {
        shadeId: offer.shadeId,
        foundationId: offer.foundationId,
        rating: Number(values.get("rating")),
        description: values.get("description"),
      });
      finish(true);
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  if (sent) return <p role="status">Feedback sent for this shade.</p>;
  return (
    <details>
      <summary>Rate this shade match</summary>
      <form onSubmit={submit}>
        <label>
          Match rating
          <select name="rating" required defaultValue="">
            <option value="">Choose a rating</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} out of 5
              </option>
            ))}
          </select>
        </label>
        <label>
          Shade feedback
          <input
            name="description"
            required
            maxLength={1500}
            placeholder="How did this colour compare?"
          />
        </label>
        <button className="textBtn" disabled={busy}>
          Submit feedback
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}

function BudgetSummary({ eligible, cap, hasFilters }) {
  const closest = eligible[0];
  if (!closest)
    return (
      <p className="notice" role="status">
        No verified in-stock offer{" "}
        {hasFilters ? "matches these filters" : "was found"} within{" "}
        {rupees(cap)}. Above-budget options and unconfirmed listings are shown
        separately when available.
      </p>
    );
  const cheapest = eligible.reduce((low, row) =>
    row.pricePaise < low.pricePaise ? row : low,
  );
  const gap = (cheapest.deltaE - closest.deltaE).toFixed(2);
  const describe = (row) => (
    <>
      <strong>
        {row.brand} · {row.name} {row.code}
      </strong>
      <p>
        {row.foundation} · {row.size}
      </p>
      <p>
        {rupees(row.pricePaise)} · ΔE00 {row.deltaE}
      </p>
      <p>
        {row.undertone} · {row.depth}
      </p>
      {row.mapping === "conflict" && (
        <p>
          Use caution. The recorded mapping disagrees with the measured colour
          difference.
        </p>
      )}
    </>
  );
  return (
    <div className="my-4">
      <h3>Options up to {rupees(cap)}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="panel">
          <p className="eyebrow">Best Shade Match</p>
          {describe(closest)}
          <p>Closest measured colour within your budget.</p>
        </div>
        <div className="panel">
          <p className="eyebrow">Best Budget-Friendly Match</p>
          {describe(cheapest)}
          <p>
            {closest.shadeId === cheapest.shadeId ? (
              "The closest option also has the lowest price."
            ) : (
              <>
                Save {rupees(closest.pricePaise - cheapest.pricePaise)}.{" "}
                {Number(gap) > 0
                  ? "Colour distance increases by " + gap + " ΔE00."
                  : "Both have the same displayed colour distance."}
              </>
            )}
          </p>
        </div>
      </div>
      <p>
        Prices are per pack. Lower ΔE00 indicates a closer colour, but even the
        nearest shade may look different on skin. Confirm the selected shade,
        size and total price on Amazon India.
      </p>
    </div>
  );
}
export function Results({ result }) {
  const [filters, filter] = useState({}),
    [sort, order] = useState("deltaE");
  const groups = [
    "withinBudget",
    "outsideBudget",
    "unknownPrice",
    "unavailable",
  ];
  const all = groups.flatMap((k) => result[k] || []);
  const [price, setPrice] = useState("");
  const fields = result.referenceOnly
    ? ["brand"]
    : ["brand", "undertone", "type", "finish"];
  const visible = (x) =>
    fields.every((k) => !filters[k] || filters[k] === x[k]) &&
    (!price || (x.pricePaise != null && x.pricePaise <= Number(price) * 100));
  const eligible = (result.withinBudget || []).filter(visible);
  const closest = eligible[0]?.shadeId;
  const hasFilters = Object.values(filters).some(Boolean) || !!price;
  return (
    <section>
      <h2>{result.source ? "Shade comparison" : "Your recommendations"}</h2>
      {result.referenceOnly && (
        <p className="notice">
          Local test catalogue · Ranked by digital swatch colour from Makeup
          API. Check a physical swatch before buying. No prices or stock have
          been verified.
        </p>
      )}
      {result.savedEstimate && (
        <p>
          Saved estimate · {result.savedEstimate.depth} ·{" "}
          {result.savedEstimate.undertone}
        </p>
      )}
      {result.source && (
        <div className="panel">
          <div className="flex gap-4 items-center">
            <Swatch rgb={result.sourceRgb} />
            <div>
              <p className="eyebrow">Your current shade</p>
              <strong>{result.source}</strong>
            </div>
          </div>
          <p>
            Lower ΔE00 means a closer colour.{" "}
            {!result.referenceOnly && (
              <>
                Compatibility counts matching undertone and depth labels, one
                point each.{" "}
              </>
            )}
            Check a swatch before buying.
          </p>
          {!all.length && (
            <p role="status">
              No other verified shades with comparable measurements are
              available.
            </p>
          )}
        </div>
      )}
      {result.analysis && (
        <div className="panel">
          <div className="flex items-center gap-4">
            <div
              className="size-16 rounded-full shrink-0"
              style={{
                backgroundColor: "rgb(" + result.analysis.rgb.join(",") + ")",
              }}
            />
            <div>
              <p className="eyebrow">Skin colour estimate</p>
              <h3>
                {result.analysis.depth} · {result.analysis.undertone} undertone
              </h3>
            </div>
          </div>
          <p>Photo quality · {result.analysis.quality}</p>
          <p>
            Confidence · {result.analysis.confidence} based on{" "}
            {result.analysis.regions.length} regions and a maximum colour
            difference of {result.analysis.spread} ΔE00 from their median.
          </p>
          <details>
            <summary>Colour measurements</summary>
            <p>
              RGB · {result.analysis.rgb.join(", ")} ({result.analysis.profile})
            </p>
            <p>CIELAB · {result.analysis.lab.join(", ")} (D65)</p>
            <p>Sampled · {result.analysis.regions.join(", ")}</p>
          </details>
          <p>
            Lighting, makeup and camera settings affect these estimates. The
            labels are uncalibrated. Confirm the colour with a physical swatch.
          </p>
        </div>
      )}
      {(result.analysis || result.savedEstimate) && !all.length && (
        <p className="notice">
          No verified shades with compatible measurements are available yet.
        </p>
      )}
      {all.length > 0 && (
        <>
          <div className="flex gap-3 flex-wrap">
            {fields.map((key) => (
              <label key={key} className="capitalize">
                {key}
                <select
                  onChange={(e) =>
                    filter({ ...filters, [key]: e.target.value })
                  }
                >
                  <option value="">All</option>
                  {[...new Set(all.map((x) => x[key]).filter(Boolean))].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </label>
            ))}
            {!result.referenceOnly && (
              <label>
                Maximum price (₹)
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  placeholder="All prices"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
            )}
            <label>
              Sort by
              <select onChange={(e) => order(e.target.value)}>
                {Object.entries({
                  deltaE: "Closest shade",
                  pricePaise: "Lowest price",
                  compatibilityScore: "Highest compatibility",
                  brand: "Brand name",
                })
                  .filter(
                    ([k]) =>
                      !result.referenceOnly || ["deltaE", "brand"].includes(k),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {!result.referenceOnly && result.maxBudgetPaise && (
            <BudgetSummary
              eligible={eligible}
              cap={result.maxBudgetPaise}
              hasFilters={hasFilters}
            />
          )}
          {groups.map((key, i) => {
            const rows = (result[key] || [])
              .filter(visible)
              .sort((a, b) =>
                sort === "brand"
                  ? a.brand.localeCompare(b.brand)
                  : sort === "compatibilityScore"
                    ? Number(b.tone) +
                        Number(b.depthMatch) -
                        (Number(a.tone) + Number(a.depthMatch)) ||
                      a.rank - b.rank
                    : a[sort] - b[sort],
              );
            if (!rows.length) return null;
            return (
              <div key={key} className="mt-6">
                <h3>
                  {
                    [
                      "Within budget",
                      "Above budget",
                      result.referenceOnly
                        ? "Closest digital swatches"
                        : "Price unconfirmed",
                      "Out of stock",
                    ][i]
                  }
                </h3>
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
                          x.shadeId === closest &&
                          "Closest within budget "}
                      </strong>
                      <div className="flex items-center gap-3">
                        <Swatch rgb={x.rgb} />
                        <h3>{x.brand}</h3>
                      </div>
                      {result.referenceOnly ? (
                        <p>Colour distance ΔE00 · {x.deltaE}</p>
                      ) : (
                        result.source && (
                          <>
                            <p className="eyebrow">
                              {evidenceLabels[x.mapping]}
                            </p>
                            <p>
                              ΔE00 {x.deltaE} · Compatibility{" "}
                              {x.compatibilityScore}/2
                            </p>
                            <p>{x.compatibility}</p>
                          </>
                        )
                      )}
                      <p>
                        {x.foundation} · {x.name} {x.code}
                      </p>
                      {!result.referenceOnly && (
                        <>
                          {" "}
                          <p>
                            {x.pricePaise != null
                              ? rupees(x.pricePaise)
                              : "Price unknown"}{" "}
                            · {x.size}
                          </p>
                          {x.overBudgetPaise > 0 && (
                            <p>
                              <strong>
                                {rupees(x.overBudgetPaise)} over budget
                              </strong>
                            </p>
                          )}
                          <details>
                            <summary>View details</summary>
                            {x.undertone} · {x.depth} · {x.type} · {x.finish}
                            {!result.source && (
                              <p>
                                ΔE00 {x.deltaE} · {x.compatibility}
                              </p>
                            )}
                            {x.checkedAt && (
                              <p>
                                Price checked{" "}
                                {new Date(x.checkedAt).toLocaleString("en-IN")}
                              </p>
                            )}
                          </details>
                        </>
                      )}
                      {matching && (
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
                      )}
                      {!result.referenceOnly && <Purchase offer={x} />}
                    </article>
                  ))}
                </div>
              </div>
            );
          })}
        </>
      )}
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
  const enabled =
    convert ||
    (mode === "find"
      ? import.meta.env.VITE_ANALYSIS_ENABLED === "true"
      : matching);
  const [choice, choose] = useState(useLocation().state || {}),
    [pinned, pin] = useState(null),
    [coverage, changeCoverage] = useState("medium"),
    [includeSourceBrand, includeBrand] = useState(false),
    [consent, agree] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [result, show] = useState(null);
  useEffect(() => {
    show(null);
    fail("");
  }, [choice, photo, budget, includeSourceBrand, coverage]);
  useEffect(() => {
    pin(null);
  }, [photo]);
  async function submit(e) {
    e.preventDefault();
    if (!connected || !enabled || busy) return;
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
            includeSourceBrand,
          }),
        );
      else if (tryOn) {
        const label = [...e.currentTarget.querySelectorAll("select")]
          .map((el) => el.selectedOptions[0]?.textContent.trim())
          .join(" · ");
        const preview = await api(
          "/tryon/render",
          "POST",
          formData({ photo, shadeId: choice.shade, consent, coverage }),
        );
        show({ ...preview, label });
      } else {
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
                <Picker choice={choice} setChoice={choose} conversion />
                <label className="check">
                  <input
                    type="checkbox"
                    checked={includeSourceBrand}
                    onChange={(e) => includeBrand(e.target.checked)}
                  />
                  Include other shades from this brand
                </label>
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
              <>
                <Picker choice={choice} setChoice={choose} conversion />
                <label>
                  Simulated coverage
                  <select
                    value={coverage}
                    onChange={(e) => changeCoverage(e.target.value)}
                  >
                    <option value="light">Light coverage</option>
                    <option value="medium">Medium coverage</option>
                    <option value="full">Full coverage</option>
                  </select>
                </label>
                {pinned && <p>Compared with {pinned.label}</p>}
                <p className="notice">
                  Visual simulation only. Your photo is processed temporarily.
                  Saving a preview is optional.
                </p>
              </>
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
            {mode === "find" && enabled && connected && (
              <p className="notice">
                Photos are processed temporarily and discarded.{" "}
                {user?.keepHistory
                  ? "Your profile saves colour estimates and ranked shade IDs."
                  : "No analysis history will be saved."}
              </p>
            )}
            <Notice>
              {convert
                ? "Conversion requires verified colour data."
                : "Local preview only. Photo processing is offline. Your image stays in this tab."}
            </Notice>
            {user &&
              choice.foundation &&
              ["foundation", "shade"].map(
                (kind) =>
                  choice[kind] && (
                    <button
                      key={kind}
                      className="textBtn"
                      type="button"
                      onClick={async () => {
                        try {
                          await api(
                            "/users/saved/" + kind + "s/" + choice[kind],
                            "PUT",
                          );
                          fail("Saved to profile.");
                        } catch (e) {
                          fail(e.message);
                        }
                      }}
                    >
                      Save {kind}
                    </button>
                  ),
              )}
            {connected && !enabled && (
              <p className="notice">
                {tryOn ? "Virtual try-on" : "Photo analysis"} is offline. Photos
                stay in this tab.
              </p>
            )}
            {connected && enabled && (
              <p role="status" className="notice">
                {!convert && !photo
                  ? "Choose a portrait to begin."
                  : mode !== "find" && !choice.shade
                    ? "Choose a brand, foundation and shade."
                    : !convert && !consent
                      ? "Tick the consent box to continue."
                      : !tryOn && !budget
                        ? "Choose a budget to continue."
                        : ""}
              </p>
            )}
            <button
              className="btn"
              disabled={
                !enabled ||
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
                  pin(null);
                  changeCoverage("medium");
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
            budget={budget}
            pinned={pinned}
            pin={pin}
            user={user}
            shade={choice.shade}
          />
        ) : (
          <Results result={result} />
        ))}
    </section>
  );
}
