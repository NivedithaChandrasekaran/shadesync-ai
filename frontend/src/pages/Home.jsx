import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ScanFace,
  Layers,
  IndianRupee,
  Sparkles,
  Plus,
  SwitchCamera,
  ShieldCheck,
} from "lucide-react";
const cards = [
  [
    ScanFace,
    "Find your shade",
    "Choose a fresh, filter-free photo in soft daylight.",
    "/find",
  ],
  [
    Layers,
    "Compare brands",
    "Start with a shade you already wear and explore alternatives.",
    "/convert",
  ],
  [
    SwitchCamera,
    "Try it on",
    "Compare a virtual preview with your original photograph.",
    "/try-on",
  ],
  [
    IndianRupee,
    "Set your budget",
    "Pick your price limit in rupees before exploring shades.",
    "/profile",
  ],
];
const faq = [
  [
    "How should I take my photo?",
    "Face a window in indirect daylight. Keep your whole face in view and skip makeup, filters and strong shadows.",
  ],
  [
    "How accurate is a match?",
    "Lighting, your camera and the way a formula dries can change the colour. A match is an estimate. Test a swatch on your jawline before buying.",
  ],
  [
    "Can I start without a photo?",
    "Yes. Use Shade Converter with a brand, foundation and shade you already know once the verified catalogue is available.",
  ],
  [
    "Where does my photo go?",
    "Your photo stays in this tab until you agree to temporary processing and submit it. Remove it or reload to clear the local copy. The server discards the original. If you choose Save to profile, the simulated image stays in your account until you delete it.",
  ],
  [
    "Can I shop for a shade here?",
    "Buy now appears only for verified, in-stock Amazon India listings checked within 24 hours. Check the selected shade and final price on Amazon India before ordering.",
  ],
];
export default function Home() {
  return (
    <>
      <div className="hero">
        <section className="wrap">
          <div>
            <p className="eyebrow">
              <Sparkles size={17} /> AI-powered shade matching
            </p>
            <h1>
              Your Perfect
              <br />
              Foundation Shade,
              <br />
              <em>Across Every Brand.</em>
            </h1>
            <p className="intro">
              Discover your skin match, explore equivalent shades across brands,
              and virtually try your favourite foundations before buying.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link className="btn" to="/find">
                Find My Shade <ArrowRight size={18} />
              </Link>
              <Link className="btn outlineBtn" to="/convert">
                <Layers size={17} /> Convert My Shade
              </Link>
            </div>
          </div>
          <figure>
            <img
              src="/portrait.webp"
              alt="Three foundation swatches on a model’s cheek"
            />
            <div
              className="palette"
              aria-label="Illustrative foundation colours"
            >
              {[
                "#f7ddc5",
                "#edc49d",
                "#dbab83",
                "#c88a62",
                "#ae714f",
                "#8d5438",
                "#693b2b",
                "#46271e",
              ].map((background) => (
                <span key={background} style={{ background }} />
              ))}
            </div>
          </figure>
        </section>
      </div>
      <section className="wrap center">
        <p className="eyebrow">The shade guide</p>
        <h2>How ShadeSync Works</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map(([Icon, title, desc, path], i) => (
            <Link key={title} className="panel card" to={path}>
              <div className="flex items-center justify-between">
                <Icon />
                <small>0{i + 1}</small>
              </div>
              <h3>{title}</h3>
              <p>{desc}</p>
              <ArrowRight size={18} />
            </Link>
          ))}
        </div>
      </section>
      <section className="wash center">
        <div className="wrap">
          <p className="eyebrow">Planned brand catalogue</p>
          <h2>Beauty brands</h2>
          <p className="brands">
            Maybelline · Lakmé · L’Oréal Paris · MAC · Fenty Beauty · Kay Beauty
            · Nykaa · Huda Beauty · Estée Lauder · Sugar Cosmetics
          </p>
          <p>
            Shade data is pending verification. No brand affiliation is implied.
          </p>
        </div>
      </section>
      <section className="wrap split">
        <div>
          <p className="eyebrow">
            <ShieldCheck size={17} /> Why choose ShadeSync AI
          </p>
          <h2>Know what goes into your match.</h2>
          <p>
            Compare colour, undertone and price separately. See when a cheaper
            option means a bigger change in shade.
          </p>
        </div>
        <div>
          <h3>Frequently asked questions</h3>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
