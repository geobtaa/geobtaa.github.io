import { useEffect, useId, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import "../styles/bbox-converter.css";

type Side = "west" | "south" | "east" | "north";

type Coordinate = {
  degrees: string;
  minutes: string;
  seconds: string;
  direction: string;
};

const SIDES: {
  key: Side;
  label: string;
  axis: "lon" | "lat";
  directions: [string, string];
}[] = [
  { key: "west", label: "West", axis: "lon", directions: ["W", "E"] },
  { key: "south", label: "South", axis: "lat", directions: ["N", "S"] },
  { key: "east", label: "East", axis: "lon", directions: ["W", "E"] },
  { key: "north", label: "North", axis: "lat", directions: ["N", "S"] },
];

// Most BTAA data is in the northern and western hemispheres.
const EMPTY: Record<Side, Coordinate> = {
  west: { degrees: "", minutes: "", seconds: "", direction: "W" },
  south: { degrees: "", minutes: "", seconds: "", direction: "N" },
  east: { degrees: "", minutes: "", seconds: "", direction: "W" },
  north: { degrees: "", minutes: "", seconds: "", direction: "N" },
};

// Returns decimal degrees, null if the degrees field is empty,
// or an error message if a value is out of range.
function toDecimal(
  c: Coordinate,
  axis: "lon" | "lat",
): number | null | string {
  if (c.degrees.trim() === "") return null;
  const d = Number(c.degrees);
  const m = c.minutes.trim() === "" ? 0 : Number(c.minutes);
  const s = c.seconds.trim() === "" ? 0 : Number(c.seconds);
  const max = axis === "lon" ? 180 : 90;
  if ([d, m, s].some((n) => !Number.isFinite(n) || n < 0)) {
    return "Enter positive numbers only; use the direction to set the hemisphere.";
  }
  if (m >= 60 || s >= 60) return "Minutes and seconds must be less than 60.";
  const value = d + m / 60 + s / 3600;
  if (value > max) return `Must be ${max}° or less.`;
  const negative = c.direction === "W" || c.direction === "S";
  return negative ? -value : value;
}

// Show the boxes as they sit on a map: North, then West and East, then South.
const MAP_ORDER = [3, 0, 2, 1];

const DECIMAL_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export default function BoundingBoxConverter() {
  const id = useId();
  const [coords, setCoords] = useState(EMPTY);
  const [copied, setCopied] = useState(false);
  const [decimals, setDecimals] = useState(6);

  const update = (side: Side, field: keyof Coordinate, value: string) => {
    setCopied(false);
    setCoords((prev) => ({ ...prev, [side]: { ...prev[side], [field]: value } }));
  };

  const results = SIDES.map((s) => toDecimal(coords[s.key], s.axis));
  const errors = results.map((r) => (typeof r === "string" ? r : ""));
  const complete = results.every((r) => typeof r === "number");
  const values = results as number[];

  let warning = "";
  if (complete && values[1] > values[3]) {
    warning = "South is greater than North. Check the latitude values.";
  } else if (complete && values[0] > values[2]) {
    warning =
      "West is greater than East. This is only correct if the box crosses the 180° meridian.";
  }

  const output = complete
    ? values.map((v) => v.toFixed(decimals)).join(",")
    : "";

  // Map preview. Leaflet needs the browser, so it loads after the page does.
  // No @types/leaflet is installed, so its objects are typed as `any`.
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const box = useRef<any>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("leaflet").then(({ default: L }) => {
      if (cancelled || !mapEl.current) return;
      // Leaflet's zoom control uses href="#" links, which fail accessibility
      // checks, so the zoom buttons are rendered below as real <button>s.
      map.current = L.map(mapEl.current, { zoomControl: false }).setView([42, -88], 4);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map.current);
      box.current = L.rectangle([[0, 0], [0, 0]], { color: "#0088ce", weight: 2 });
      setMapReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
    };
  }, []);

  const boxKey = complete ? values.join(",") : "";
  useEffect(() => {
    if (!mapReady) return;
    if (!boxKey) {
      box.current.remove();
      return;
    }
    const [w, s, e, n] = values;
    // A box that crosses the 180° meridian has West > East.
    const east = w > e ? e + 360 : e;
    const bounds = [[s, w], [n, east]];
    box.current.setBounds(bounds).addTo(map.current);
    map.current.fitBounds(bounds, { padding: [20, 20] });
  }, [mapReady, boxKey]);

  const copy = async () => {
    await navigator.clipboard.writeText(output);
    setCopied(true);
  };

  return (
    <div className="bbox-wrap">
      <div className="bbox-grid">
        {MAP_ORDER.map((i) => {
          const side = SIDES[i];
          const c = coords[side.key];
          const prefix = `${id}-${side.key}`;
          return (
            <fieldset className={`bbox-side bbox-${side.key}`} key={side.key}>
              <legend>
                {side.label}{" "}
                <span className="bbox-axis">
                  ({side.axis === "lon" ? "longitude" : "latitude"})
                </span>
              </legend>
              <div className="bbox-inputs">
                <label htmlFor={`${prefix}-d`}>
                  <span>Degrees</span>
                  <input
                    id={`${prefix}-d`}
                    inputMode="decimal"
                    value={c.degrees}
                    onChange={(e) => update(side.key, "degrees", e.target.value)}
                  />
                </label>
                <label htmlFor={`${prefix}-m`}>
                  <span>Minutes</span>
                  <input
                    id={`${prefix}-m`}
                    inputMode="decimal"
                    value={c.minutes}
                    onChange={(e) => update(side.key, "minutes", e.target.value)}
                  />
                </label>
                <label htmlFor={`${prefix}-s`}>
                  <span>Seconds</span>
                  <input
                    id={`${prefix}-s`}
                    inputMode="decimal"
                    value={c.seconds}
                    onChange={(e) => update(side.key, "seconds", e.target.value)}
                  />
                </label>
                <label htmlFor={`${prefix}-dir`}>
                  <span>Direction</span>
                  <select
                    id={`${prefix}-dir`}
                    value={c.direction}
                    onChange={(e) => update(side.key, "direction", e.target.value)}
                  >
                    {side.directions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {errors[i] && (
                <p className="bbox-error" role="alert">
                  {errors[i]}
                </p>
              )}
            </fieldset>
          );
        })}
      </div>

      <div className="bbox-output">
        <label htmlFor={`${id}-decimals`} className="bbox-decimals">
          <span>Decimal places</span>
          <select
            id={`${id}-decimals`}
            value={decimals}
            onChange={(e) => {
              setDecimals(Number(e.target.value));
              setCopied(false);
            }}
          >
            {DECIMAL_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={`${id}-out`}>Bounding box (W,S,E,N)</label>
        <div className="bbox-output-row">
          <input
            id={`${id}-out`}
            readOnly
            value={output}
            placeholder="Enter all four coordinates to see the result"
          />
          <button type="button" onClick={copy} disabled={!output}>
            {copied ? "Copied!" : "Copy"}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setCoords(EMPTY);
              setCopied(false);
            }}
          >
            Clear
          </button>
        </div>
        {warning && <p className="bbox-warning">{warning}</p>}
      </div>

      <div className="bbox-map-wrap">
        <div
          ref={mapEl}
          className="bbox-map"
          role="img"
          aria-label="Map preview of the bounding box"
        />
        <div className="bbox-zoom" role="group" aria-label="Map zoom">
          <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
            −
          </button>
        </div>
      </div>
    </div>
  );
}
