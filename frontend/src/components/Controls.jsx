import React, { useEffect, useState, useRef } from "react";
import { UploadCloud, Trash2 } from "lucide-react";
import { api, connected } from "../services/api";
export function Notice({ children }) {
  return !connected && <p className="notice">{children}</p>;
}
export function Budget({ budget, setBudget }) {
  return (
    <fieldset>
      <legend>Maximum budget</legend>
      <div className="flex gap-2 flex-wrap">
        {[500, 1000, 1500, 2000].map((v) => (
          <button
            type="button"
            className="chip"
            key={v}
            aria-pressed={Number(budget) === v}
            onClick={() => setBudget(String(v))}
          >
            ₹{v.toLocaleString("en-IN")}
          </button>
        ))}
      </div>
      <label>
        Custom budget (₹)
        <input
          type="number"
          min="1"
          max="1000000"
          step="1"
          value={budget}
          placeholder="Enter amount"
          required
          onChange={(e) => setBudget(e.target.value)}
        />
      </label>
    </fieldset>
  );
}
export function usePreview(file) {
  const [url, set] = useState(undefined);
  useEffect(() => {
    if (!file) {
      set(undefined);
      return;
    }
    const src = URL.createObjectURL(file);
    set(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url;
}
export function Photo({ photo, setPhoto }) {
  const url = usePreview(photo),
    seq = useRef(0);
  const [error, setError] = useState("");
  async function load(file) {
    const id = ++seq.current;
    setError("");
    if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return setError("Choose a JPEG, PNG or WebP image.");
    if (file.size > 10 * 1024 * 1024)
      return setError("Choose a file up to 10 MB.");
    try {
      const bitmap = await createImageBitmap(file);
      const tooLarge = bitmap.width * bitmap.height > 20000000;
      bitmap.close();
      if (id !== seq.current) return;
      if (tooLarge) return setError("Choose a photo up to 20 megapixels.");
      setPhoto(file);
    } catch {
      if (id === seq.current)
        setError("Cannot read this photo. Try another file.");
    }
  }
  return (
    <div>
      <h3>Your photograph</h3>
      <p>
        Face the camera in neutral daylight. Keep your face visible and avoid
        heavy makeup, filters, coloured light and strong shadows.
      </p>
      {photo ? (
        <>
          <img className="preview" src={url} alt="Your selected photograph" />
          <button
            className="textBtn"
            type="button"
            onClick={() => {
              seq.current++;
              setPhoto(null);
            }}
          >
            <Trash2 size={16} /> Remove photo
          </button>
        </>
      ) : (
        <label
          className="drop focus-within:outline-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            load(e.dataTransfer.files[0]);
          }}
        >
          <UploadCloud size={32} />
          Drop a photo here<span>JPG, PNG or WebP · Up to 10 MB</span>
          <span className="btn outlineBtn">Browse files</span>
          <input
            type="file"
            aria-label="Upload photograph"
            className="sr-only"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              if (e.target.files.length) load(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Picker({ choice, setChoice, conversion = false }) {
  const [lists, set] = useState([[], [], []]),
    [error, fail] = useState("");
  const [loaded, ready] = useState(false),
    [attempt, retry] = useState(0);
  const { brand, foundation, shade } = choice;
  useEffect(() => {
    if (!connected) return;
    let active = true;
    fail("");
    ready(false);
    const paths = [
      "/brands",
      brand && "/foundations?brandId=" + encodeURIComponent(brand),
      foundation &&
        "/foundations/" + encodeURIComponent(foundation) + "/shades",
    ];
    set([[], [], []]);
    Promise.all(paths.map((path) => (path ? api(path) : [])))
      .then((items) => {
        if (active) {
          if (conversion)
            items[2] = items[2].filter(
              (x) =>
                x.protocol === "D65-2" ||
                (x.protocol === "sRGB" && x.verification === "reference"),
            );
          set(items);
          ready(true);
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [brand, foundation, conversion, attempt]);
  return (
    <div>
      {lists[0].some(
        (x) => x.developmentOnly && x.description === "Digital swatch",
      ) && (
        <p className="notice">
          Local catalogue · Digital swatches from Makeup API. Colours are
          estimates and availability varies.
        </p>
      )}
      {["Brand", "Foundation", "Shade"].map((name, i) => (
        <label key={name}>
          {name}
          <select
            required
            disabled={!lists[i].length}
            value={[brand, foundation, shade][i] || ""}
            onChange={(e) => {
              let v = e.target.value;
              setChoice(
                [
                  { brand: v },
                  { brand, foundation: v },
                  { brand, foundation, shade: v },
                ][i],
              );
            }}
          >
            <option value="">Choose {name.toLowerCase()}</option>
            {lists[i].map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} {x.code}
              </option>
            ))}
          </select>
        </label>
      ))}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className="textBtn"
            onClick={() => retry(attempt + 1)}
          >
            Retry catalogue
          </button>
        </p>
      )}
      {loaded && !lists[0].length && (
        <p role="status">
          The catalogue is empty. You can still use Find My Shade for a skin
          colour estimate.
        </p>
      )}
      {loaded && brand && !lists[1].length && (
        <p role="status">No foundations are listed for this brand.</p>
      )}
      {loaded && foundation && !lists[2].length && (
        <p role="status">
          {conversion
            ? "No verified D65 measurements for this product. Choose another foundation."
            : "No verified shades for this foundation."}
        </p>
      )}
      <Notice>
        Verified shades will appear when the catalogue is connected.
      </Notice>
    </div>
  );
}
