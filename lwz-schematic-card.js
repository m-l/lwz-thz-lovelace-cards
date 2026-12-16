/**
 * lwz-schematic-card.js
 *
 * A live, animated system schematic for a Stiebel Eltron / Tecalor
 * LWZ 303/403 SOL heat pump (the `thz` integration), laid out after the
 * function diagram in the installation manual (section 8.4):
 *
 *   condenser -> electric booster -> split:
 *       circulation pump (20) -> heating flow -> floor circuit
 *       cylinder primary pump (17) -> coil in the 200 l DHW cylinder
 *   heating return + coil return -> solar heat exchanger (14) -> condenser
 *
 * Optional extras for houses that have them: solar collectors, a
 * water-jacket fireplace that injects into the floor flow through a
 * thermostatic mixing valve, and a DHW preheat tank on the cold-water
 * line that the fireplace charges with its surplus heat.
 *
 * - Pipes are coloured by temperature (blue = cold, red = hot) and get a
 *   moving dash while they carry flow; idle pipes are dimmed, pipes whose
 *   temperature isn't known right now are grey.
 * - Compressor and pumps spin while running, booster stages glow, flames
 *   flicker while the fireplace burns.
 * - Every value is clickable and opens the entity's more-info dialog.
 * - Built once and then updated in place, so animations don't restart.
 *
 * --- Example Lovelace card config -----------------------------------
 * type: custom:lwz-schematic-card
 * title: LWZ 403 SOL
 * solar: true          # draw collectors + solar heat exchanger (default true)
 * fireplace: true      # draw the fireplace (default true)
 * preheat_tank: true   # draw the DHW preheat tank on the cold-water line (default false)
 * preheat_volume: 200  # litres shown on the preheat tank (null: no label)
 * ventilation: true    # draw the ventilation fan box (default true)
 * min_width: 960       # px; below this the card scrolls sideways (0 = always shrink)
 * stale_minutes: 25    # flag the LWZ data as stale after this many minutes without updates
 * status_chips: anomalies   # header chips: "anomalies" (default) or "all"
 * mode_control: true  # operating-mode dropdown in the header (writes select.lwz403_p_op_mode)
 * header_items:       # optional: your own header row (replaces mode_control's placement)
 *   - type: op_mode    # the operating-mode dropdown
 *   - entity: sensor.house_power          # value: icon, name, state; tap = more-info
 *     name: House
 *     icon: mdi:lightning-bolt
 *   - type: button                        # button: lit while its entity is on
 *     entity: script.lwz_live_mode
 *     name: Live
 *     icon: mdi:play-speed
 *     tap_action: { action: toggle }      # toggle | more-info | perform-action | navigate | url | none
 * room_target: 20.8   # number, entity id, or Jinja template; colours the indoor average
 * room_band: 0.2       # ± around room_target counted as on target
 * house_labels:
 *   upper: Upstairs hall
 *   ground: Living room
 * entities:            # your own room sensors; a room without one isn't drawn
 *   upper: sensor.upstairs_hall_temperature
 *   ground: sensor.living_room_temperature
 *   feels: sensor.indoor_average
 * entities:            # override any key of LWZ_DEFAULT_ENTITIES below
 *   preheat: sensor.my_preheat_tank_temp
 * Best placed alone in a view of type "panel" so it gets the full width.
 * -----------------------------------------------------------------------
 */

const LWZ_DEFAULT_ENTITIES = {
  // refrigerant side
  outside: "sensor.lwz403_outside_temp",
  outside_f: "sensor.lwz403_outside_temp_filtered",
  evap: "sensor.lwz403_evaporator_temp",
  hot_gas: "sensor.lwz403_hot_gas_temp",
  condenser: "sensor.lwz403_condenser_temp",
  p_nd: "sensor.lwz403_p_nd",
  p_hd: "sensor.lwz403_p_hd",
  compressor: "binary_sensor.lwz403_compressor",
  // thz's own defrost bit never changes on some units; the LWZ package's
  // detected sensor is used too (either one on = defrost)
  defrost: "binary_sensor.lwz403_defrost_detected",
  defrost_raw: "binary_sensor.lwz403_defrost",
  ice: "binary_sensor.lwz403_evaporator_ice_monitor",
  // ventilation
  fan_main: "sensor.lwz403_main_ventilator_power",   // expelled-air (heat pump) fan, P48 speed %
  fan_in: "sensor.lwz403_input_ventilator_power",
  fan_out: "sensor.lwz403_output_ventilator_power",
  // measured fan speeds (Hz); only used for how fast the fan icons spin
  fan_main_hz: "sensor.lwz403_main_ventilator_speed",
  fan_in_hz: "sensor.lwz403_input_ventilator_speed",
  fan_out_hz: "sensor.lwz403_output_ventilator_speed",
  // water side
  flow: "sensor.lwz403_flow_temp",
  ret: "sensor.lwz403_return_temp",
  dhw: "sensor.lwz403_dhw_temp",
  dhw_set: "sensor.lwz403_dhw_set_temp",
  heat_set: "sensor.lwz403_heat_set_temp",
  heat_temp: "sensor.lwz403_heat_temp",
  integral: "sensor.lwz403_integral_heat",
  // COP sensors (template sensors from the LWZ package; optional). If missing,
  // the card still computes COP itself and a click opens the electric power instead.
  cop: "sensor.lwz403_cop",
  cop_hc_day: "sensor.lwz403_cop_heating_today",
  cop_dhw_day: "sensor.lwz403_cop_dhw_today",
  flow_prop: "number.lwz403_p19_flow_proportion_hc1",   // P19: weight of flow vs return in the HC actual value
  dhw_mode: "binary_sensor.lwz403_heating_dhw",
  hc_mode: "binary_sensor.lwz403_heating_hc",
  hc_pump: "binary_sensor.lwz403_pump_hc",
  hc_pump2: "binary_sensor.lwz403_heating_circuit_pump",
  dhw_pump: "binary_sensor.lwz403_dhw_pump",
  boost1: "binary_sensor.lwz403_booster_stage1",
  boost2: "binary_sensor.lwz403_booster_stage2",
  boost3: "binary_sensor.lwz403_booster_stage3",
  // solar
  collector: "sensor.lwz403_collector_temp",
  solar_pump: "binary_sensor.lwz403_solar_pump",
  // power / energy
  pel: "sensor.lwz403_actual_power_pel",
  qc: "sensor.lwz403_actual_power_qc",
  el_hc_day: "sensor.lwz403_s_electr_hcday",
  heat_hc_day: "sensor.lwz403_s_heat_hcday",
  el_dhw_day: "sensor.lwz403_s_electr_dhwday",
  heat_dhw_day: "sensor.lwz403_s_heat_dhwday",
  recovered_day: "sensor.lwz403_s_heat_recovered_day",
  // status
  season: "sensor.lwz403_season_mode",
  hc_op_mode: "sensor.lwz403_hc_op_mode",
  dhw_op_mode: "sensor.lwz403_dhw_op_mode",
  op_mode: "select.lwz403_p_op_mode",
  evu: "binary_sensor.lwz403_evu_release",
  faults: "sensor.lwz403_number_of_faults",
  clock: "sensor.lwz403_sec",   // changes on every poll of the clock block: used for the "data is stale" check
  // house
  room_set: "sensor.lwz403_room_set_temp",
  rc: "sensor.lwz403_inside_temp_rc",
  // your own room sensors (optional; each one is only drawn when set)
  upper: null,    // e.g. sensor.upstairs_hall_temperature
  ground: null,   // e.g. sensor.living_room_temperature
  feels: null,    // indoor average shown under the roof

  // fireplace
  fire_pump: "binary_sensor.lwz403_oven_fireplace",
  // optional fireplace extras from your own sensors/helpers (null: not shown)
  fire_water: null,     // water temperature at the jacket exit; only valid while the fireplace pump runs
  fire_burning: null,   // binary sensor: fire burning
  fire_hold: null,      // timer that keeps the "burning" state between logs
  fire_fan: null,       // switch of a fan blowing warm air from the fireplace
  logs_today: null,     // counter of logs put in today
  logs_fc: null,        // forecast of logs needed today
  preheat: null,
};

const LWZ_MODE_LABELS = {
  standby: "Standby", automatic: "Automatic", daymode: "Day mode", setback: "Setback",
  dhwmode: "DHW only", manual: "Manual", emergency: "Emergency",
};

// Polish translations, used when the HA user's language is Polish.
// Keys are the English strings; {x} are placeholders. Missing keys fall back
// to English.
const LWZ_I18N = {
  pl: {
    "LWZ heat pump": "Pompa ciepła LWZ",
    "operating mode": "tryb pracy",
    "Outside": "Na zewnątrz",
    "filtered {v} °C": "filtrowana {v} °C",
    "HP fan": "Went. PC",
    "Ventilation": "Wentylacja",
    "supply": "nawiew",
    "exhaust": "wywiew",
    "Evaporator": "Parownik",
    "❄ DEFROST": "❄ ODSZRANIANIE",
    "Compressor": "Sprężarka",
    "compressor": "sprężarka",
    "hot gas": "gorący gaz",
    "expansion": "zawór rozprężny",
    "Condenser": "Skraplacz",
    "Hot water": "Ciepła woda",
    "set {v}": "zadana {v}",
    "HC pump": "pompa CO",
    "DHW pump": "pompa ciepłej wody",
    "flow": "zasil.",
    "return": "powrót",
    "Booster": "Grzałka",
    "solar HX": "wymiennik sol.",
    "solar": "pompa",
    "pump": "sol.",
    "collectors": "kolektory",
    "solar pump on": "pompa solarna pracuje",
    "preheat": "podgrzew",
    "cold water in": "zimna woda",
    "indoor avg": "średnio w domu",
    "target {t} ±{b}": "cel {t} ±{b}",
    "Upstairs": "Piętro",
    "Salon": "Salon",
    "Ground floor": "Parter",
    "LWZ room sensor": "czujnik pokojowy LWZ",
    "room setpoint": "zadana pokojowa",
    "fan": "wentylator",
    "fan on": "wentylator wł.",
    "fan off": "wentylator wył.",
    "mix ≤{v}°": "mieszanie ≤{v}°",
    "Now": "Teraz",
    "electric": "prąd",
    "heat": "ciepło",
    "Heating today": "Ogrzewanie dziś",
    "recovered": "odzysk",
    "DHW today": "Ciepła woda dziś",
    "HC temp": "Temp. CO",
    "target": "zadana",
    "actual": "rzeczywista",
    "logs today": "polana dziś",
    "refrigerant (R407C)": "czynnik (R407C)",
    "heating water": "woda grzewcza",
    "no flow": "brak przepływu",
    "off": "wył.",
    "defrost": "odszranianie",
    "{v} °C · off": "{v} °C · wył.",
    "actual = {a}% flow + {b}% ret.": "rzecz. = {a}% zasil. + {b}% powr.",
    "idle": "postój",
    "heating hot water": "grzanie ciepłej wody",
    "heating floors": "grzanie CO",
    "circulating": "cyrkulacja",
    " (compressor {v})": " (sprężarka {v})",
    "booster stage {n}": "grzałka, stopień {n}",
    "ice monitor!": "oblodzenie!",
    "fireplace pump running": "pompa kominka pracuje",
    "fireplace burning": "kominek się pali",
    "solar pump running": "pompa solarna pracuje",
    "winter": "zima",
    "summer": "lato",
    "HC {v}": "CO {v}",
    "EVU ok": "EVU ok",
    "EVU blocked": "blokada EVU",
    "{n} fault(s)": "błędy: {n}",
    "no faults": "brak błędów",
    "⚠ LWZ data stale: last update {t} ({m} min ago)": "⚠ Nieaktualne dane LWZ: ostatnio {t} ({m} min temu)",
    "LWZ data: {t}": "Dane LWZ: {t}",
    'Switch the LWZ to "{v}"?': "Przełączyć LWZ na „{v}”?",
    'Run "{v}"?': "Uruchomić „{v}”?",
    // operating modes
    "Standby": "Gotowość",
    "Automatic": "Automatyczny",
    "Day mode": "Dzienny",
    "Setback": "Obniżony",
    "DHW only": "Tylko ciepła woda",
    "Manual": "Ręczny",
    "Emergency": "Awaryjny",
  },
};

// Temperature at which the fireplace's thermostatic mixing valve limits
// the water it injects into the floor flow (config: fire_mix_limit).
const LWZ_FIRE_MIX_LIMIT = 42;

// ---------- helpers ---------------------------------------------------------

// Colour scales: the water side spans the heat pump's working range, the
// refrigerant side its much wider one (evaporating below 0, hot gas near 100).
const LWZ_SCALES = { water: [15, 55], ref: [-15, 95] };

function lwzTempColor(t, scale = "water") {
  if (t === null || t === undefined || Number.isNaN(t)) return null;
  const [lo, hi] = LWZ_SCALES[scale] || LWZ_SCALES.water;
  // lo -> hue 215 (blue), hi -> hue 0 (red)
  const f = Math.min(1, Math.max(0, (t - lo) / (hi - lo)));
  const hue = 215 - 215 * f;
  return `hsl(${hue.toFixed(0)}, 78%, ${(52 - 6 * f).toFixed(0)}%)`;
}

function lwzEsc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

const LWZ_CSS = `
  ha-card { padding: 8px 8px 4px; overflow: hidden; }
  .wrap { overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; }
  svg { width: 100%; min-width: var(--lwz-min-width, 960px); height: auto; display: block; font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); }
  .t   { fill: var(--primary-text-color); font-size: 15px; }
  .ts  { fill: var(--secondary-text-color); font-size: 12.5px; }
  .tl  { fill: var(--secondary-text-color); font-size: 12.5px; letter-spacing: .04em; text-transform: uppercase; }
  .tb  { fill: var(--primary-text-color); font-size: 22px; font-weight: 500; }
  .tbb { fill: var(--primary-text-color); font-size: 32px; font-weight: 500; }
  .title { fill: var(--primary-text-color); font-size: 22px; font-weight: 500; }
  .v { cursor: pointer; }
  .v:hover { text-decoration: underline; }
  .box { fill: var(--secondary-background-color, rgba(127,127,127,.08)); stroke: var(--divider-color, rgba(127,127,127,.3)); stroke-width: 1.5; }
  .outline { fill: none; stroke: var(--secondary-text-color); stroke-width: 2; }
  .unit { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 2; }
  .pipe { fill: none; stroke-width: 9; stroke-linecap: round; stroke-linejoin: round; transition: stroke 1.5s, opacity .6s, stroke-width .6s; }
  .thin .pipe { stroke-width: 6; }
  .gap  { fill: none; stroke: var(--card-background-color, #fff); stroke-width: 15; }
  .dash { fill: none; stroke: rgba(255,255,255,.75); stroke-width: 3; stroke-linecap: round;
          stroke-dasharray: 2 16; opacity: 0; transition: opacity .6s; }
  /* only pipes that carry flow are drawn full width; idle ones are thin and faint */
  .pipeg:not(.flowing) .pipe { stroke-width: 3.5; opacity: .45; }
  .pipeg:not(.flowing) .gap { stroke-width: 8; }
  .pipeg.stale .pipe { stroke: var(--disabled-text-color, #888) !important; stroke-width: 3; opacity: .35; }
  .pipeg.stale .gap { stroke-width: 7; }
  .pipeg.faint .pipe { stroke-width: 3; opacity: .3; }
  .flowing .dash { opacity: 1; animation: lwzflow .9s linear infinite; }
  .flowing.rev .dash { animation-direction: reverse; }
  @keyframes lwzflow { to { stroke-dashoffset: -18; } }
  /* refrigerant (R407C): narrower pipe, long dark dashes instead of white dots,
     so it can't be mistaken for (thin) water pipes */
  .ref .pipe { stroke-width: 6; }
  .ref .dash { stroke: rgba(0,0,0,.6); stroke-dasharray: 11 5; stroke-width: 2.5; stroke-linecap: butt; }
  .flowing.ref .dash { animation-name: lwzflowref; }
  @keyframes lwzflowref { to { stroke-dashoffset: -16; } }
  .rotor { transform-box: fill-box; transform-origin: center; }
  .running .rotor { animation: lwzspin 1.1s linear infinite; }
  .running > circle.unit { fill: rgba(102,187,106,.35); stroke: #66bb6a; }
  .fan .rotor path { fill: var(--secondary-text-color); opacity: .55; }
  .fanspin .rotor { animation: lwzspin var(--spin, 1s) linear infinite; }
  .fanspin .rotor path { fill: #4fc3f7; opacity: 1; }
  .fanspin > circle.unit { stroke: #4fc3f7; }
  @keyframes lwzspin { to { transform: rotate(360deg); } }
  .on-glow { filter: drop-shadow(0 0 6px rgba(255,140,0,.9)); }
  .chip { font-size: 12.5px; }
  .air { stroke: var(--secondary-text-color); stroke-width: 2.5; fill: none; opacity: .35;
         stroke-dasharray: 6 6; marker-end: url(#lwzArrow); }
  .airflow .air { opacity: .9; animation: lwzair 1s linear infinite; }
  @keyframes lwzair { to { stroke-dashoffset: -12; } }
  .flame { transform-box: fill-box; transform-origin: 50% 100%; }
  .burning .flame { animation: lwzflick 0.9s ease-in-out infinite alternate; }
  .burning .flame.f2 { animation-duration: 0.7s; animation-delay: .2s; }
  .burning .flame.f3 { animation-duration: 1.1s; animation-delay: .1s; }
  @keyframes lwzflick { from { transform: scaleY(.85) skewX(-3deg); } to { transform: scaleY(1.1) skewX(3deg); } }
  .fireoff .flame { opacity: 0; }
  .hotair { stroke: hsl(20,85%,55%); stroke-width: 4; fill: none; stroke-dasharray: 8 8; opacity: 0; marker-end: url(#lwzArrowHot); }
  .fanon .hotair { opacity: .9; animation: lwzair .8s linear infinite; }
  .defrost-on { animation: lwzblink 1s step-end infinite; }
  @keyframes lwzblink { 50% { opacity: .2; } }
  .hidden { display: none; }
  .modebox { display: flex; align-items: center; justify-content: flex-end; gap: 8px; height: 100%;
             font-size: 13px; color: var(--secondary-text-color); font-family: inherit; }
  .modebox select { font: inherit; font-size: 14px; color: var(--primary-text-color);
             background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #888);
             border-radius: 6px; padding: 3px 6px; cursor: pointer; }
  .modebox select:disabled { opacity: .5; cursor: progress; }
  .hdr { display: flex; flex-wrap: wrap; justify-content: flex-end; align-content: center; align-items: center;
         gap: 4px 10px; height: 100%; box-sizing: border-box; font-family: inherit; font-size: 13px;
         color: var(--secondary-text-color); }
  .hdr .chips { display: contents; }
  .hchip { white-space: nowrap; color: var(--primary-text-color); }
  .hchip i { font-style: normal; margin-right: 3px; }
  .hitem, .hbtn { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; box-sizing: border-box;
         border: 1px solid var(--divider-color, rgba(127,127,127,.35)); border-radius: 13px; white-space: nowrap;
         font: inherit; font-size: 13px; color: var(--primary-text-color); background: var(--card-background-color, transparent);
         cursor: pointer; user-select: none; -webkit-user-select: none; }
  .hitem:hover, .hbtn:hover { border-color: var(--primary-color, #03a9f4); }
  .hitem .hname { color: var(--secondary-text-color); }
  .hitem .hval { font-weight: 500; }
  .hbtn.on { background: var(--primary-color, #03a9f4); border-color: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); }
  .hdr ha-icon { --mdc-icon-size: 17px; display: inline-flex; }
  .hdr .modebox { height: auto; }
  @media (prefers-reduced-motion: reduce) {
    .flowing .dash, .running .rotor, .fanspin .rotor, .airflow .air, .burning .flame, .fanon .hotair, .defrost-on { animation: none; }
  }
`;

// A pipe = optional gap stroke + coloured base + moving dash overlay.
function lwzPipe(id, d, opts = {}) {
  return `<g id="${id}" class="pipeg ${opts.thin ? "thin" : ""} ${opts.ref ? "ref" : ""}">
    ${opts.gap ? `<path class="gap" d="${d}"/>` : ""}
    <path class="pipe" d="${d}"/>
    <path class="dash" d="${d}"/>
  </g>`;
}

// A clickable value text; `k` identifies it for updates, `e` = entity key.
function lwzVal(k, x, y, cls = "t", anchor = "middle", e = k) {
  return `<text id="v_${k}" data-e="${e}" class="${cls} v" x="${x}" y="${y}" text-anchor="${anchor}">--</text>`;
}

// A pump symbol (circle + rotor) centred at x,y.
function lwzPump(id, e, x, y, r = 14) {
  const a = r * 0.6;
  return `<g id="${id}" data-e="${e}" class="v">
    <circle class="unit" cx="${x}" cy="${y}" r="${r}"/>
    <g class="rotor"><path d="M${x - a},${y} h${2 * a} M${x},${y - a} v${2 * a}" stroke="var(--primary-text-color)" stroke-width="3" stroke-linecap="round"/></g>
  </g>`;
}

// A fan symbol (housing + three blades) centred at x,y. Spins with .fanspin;
// the speed comes from the --spin custom property set in _update.
function lwzFan(id, e, x, y, r = 10) {
  const b = r * 0.82;
  let blades = "";
  for (let k = 0; k < 3; k++) {
    blades += `<path d="M${x},${y} C${x + b * 0.15},${y - b * 0.7} ${x + b * 0.75},${y - b * 0.75} ${x + b * 0.8},${y - b * 0.2} Z" transform="rotate(${k * 120} ${x} ${y})"/>`;
  }
  return `<g id="${id}" data-e="${e}" class="v fan">
    <circle class="unit" cx="${x}" cy="${y}" r="${r}"/>
    <g class="rotor"><circle cx="${x}" cy="${y}" r="${b}" fill="none" stroke="none"/>${blades}</g>
  </g>`;
}

// A zig-zag coil starting at x,y going down.
function lwzCoil(x, y, w, turns, pitch) {
  let d = "";
  for (let i = 0; i < turns; i++) d += ` l${w},${pitch / 2} l${-w},${pitch / 2}`;
  return d;
}

// ---------- card -------------------------------------------------------------

class LWZSchematicCard extends HTMLElement {
  setConfig(config) {
    this._config = {
      title: null,          // null: translated default
      solar: true,
      fireplace: true,
      preheat_tank: false,
      preheat_volume: 200,  // litres shown on the preheat tank; null hides it
      ventilation: true,
      fire_mix_limit: LWZ_FIRE_MIX_LIMIT,
      room_target: null,
      room_band: 0.2,
      stale_minutes: 25,
      status_chips: "anomalies",
      mode_control: true,
      header_items: null,   // null: [op_mode] when mode_control, else nothing
      ...config,
      entities: { ...LWZ_DEFAULT_ENTITIES, ...(config.entities || {}) },
      house_labels: { upper: null, ground: null, ...(config.house_labels || {}) },
    };
    this.style.setProperty("--lwz-min-width", `${Number(this._config.min_width ?? 960)}px`);
    this._built = false;
    if (this._hass) this._update();
  }

  static getStubConfig() {
    return {};
  }

  getCardSize() {
    return 10;
  }

  getGridOptions() {
    return { columns: "full", min_columns: 12, rows: "auto" };
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  connectedCallback() {
    this._tick = setInterval(() => this._update(), 60000);
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    this._unsubTarget?.then((unsub) => unsub()).catch(() => {});
    this._unsubTarget = null;
  }

  // room_target: a number, an entity id, or a Jinja template rendered live
  _roomTarget() {
    const t = this._config.room_target;
    if (t === null || t === undefined || t === "") return null;
    if (typeof t === "number") return t;
    const str = String(t);
    if (str.includes("{")) {
      if (!this._unsubTarget && this._hass?.connection) {
        this._unsubTarget = this._hass.connection.subscribeMessage(
          (msg) => { this._targetVal = parseFloat(msg.result); this._update(); },
          { type: "render_template", template: str },
        );
        this._unsubTarget.catch(() => { this._unsubTarget = null; });
      }
      return Number.isFinite(this._targetVal) ? this._targetVal : null;
    }
    const st = this._hass?.states[str];
    const v = st ? parseFloat(st.state) : NaN;
    return Number.isNaN(v) ? null : v;
  }

  // ---------- i18n ----------
  _t(str, vars = {}) {
    const tr = (LWZ_I18N[this._lang] || {})[str] ?? str;
    return tr.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
  }

  // Numbers follow the HA user's number-format setting (decimal comma for
  // Polish unless set otherwise).
  _n(v, digits = 1) {
    const loc = this._hass?.locale || {};
    const lang = loc.language || this._hass?.language || "en";
    const map = { language: lang, system: undefined, comma_decimal: "en-US", decimal_comma: "de", space_comma: "fr", none: "en-US" };
    const nf = loc.number_format || "language";
    const key = `${nf}|${lang}|${digits}`;
    this._nfCache = this._nfCache || new Map();
    if (!this._nfCache.has(key)) {
      let f = null;
      try {
        f = new Intl.NumberFormat(nf in map ? map[nf] : lang, {
          minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: nf !== "none",
        });
      } catch (e) { /* fall back to toFixed */ }
      this._nfCache.set(key, f);
    }
    const f = this._nfCache.get(key);
    return f ? f.format(v) : v.toFixed(digits);
  }

  // ---------- state access ----------
  _st(key) {
    const id = this._config.entities[key];
    return id && this._hass ? this._hass.states[id] : undefined;
  }
  _num(key) {
    const s = this._st(key);
    if (!s) return null;
    const v = parseFloat(s.state);
    return Number.isNaN(v) ? null : v;
  }
  _on(key) {
    const s = this._st(key);
    return !!s && (s.state === "on" || s.state === "active");
  }
  _str(key) {
    const s = this._st(key);
    return s && s.state !== "unavailable" && s.state !== "unknown" ? s.state : null;
  }

  // ---------- build ----------
  _build() {
    const c = this._config;
    const hide = (flag) => (flag ? "" : "hidden");
    const T = (str, vars) => this._t(str, vars);
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });

    let condCoil = "M570,125 H582", cx = 582;
    for (let y = 125; y < 405; y += 20) { cx = cx === 582 ? 610 : 582; condCoil += ` L${cx},${y + 20}`; }
    condCoil += " H570";
    let evapCoil = "M250,405 H204";
    for (let i = 1; i <= 10; i++) evapCoil += ` V${405 - 28 * i} H${i === 10 ? 250 : (i % 2 ? 246 : 204)}`;
    const evapFins = Array.from({ length: 8 }, (_, i) =>
      `<line x1="${207 + i * 5.2}" x2="${207 + i * 5.2}" y1="114" y2="426" stroke="var(--divider-color, #999)" stroke-width="1"/>`).join("");
    const fins = (x0, x1) =>
      Array.from({ length: 21 }, (_, i) => `<line x1="${x0}" x2="${x1}" y1="${122 + i * 15}" y2="${122 + i * 15}" stroke="var(--divider-color, #999)" stroke-width="1.2"/>`).join("");

    // DHW coil: enters the cylinder from the left at y 330, 5 turns down, leaves at y 455
    const coil = `M780,220 V290 H830${lwzCoil(830, 290, 60, 5, 24)}`;   // exits at y 410 = return line height

    this.shadowRoot.innerHTML = `
<style>${LWZ_CSS}</style>
<ha-card>
<div class="wrap"><svg viewBox="0 0 1365 732" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <marker id="lwzArrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="var(--secondary-text-color)"/></marker>
    <marker id="lwzArrowHot" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="hsl(20,85%,55%)"/></marker>
    <linearGradient id="lwzTank" x1="0" y1="0" x2="0" y2="1">
      <stop id="tankTop" offset="0" stop-color="#888"/>
      <stop id="tankBot" offset="1" stop-color="#888"/>
    </linearGradient>
    <linearGradient id="lwzEvapRef" gradientUnits="userSpaceOnUse" x1="0" y1="405" x2="0" y2="125">
      <stop id="evapRIn" offset="0" stop-color="#888"/><stop id="evapROut" offset="1" stop-color="#888"/>
    </linearGradient>
    <linearGradient id="lwzCondRef" gradientUnits="userSpaceOnUse" x1="0" y1="125" x2="0" y2="405">
      <stop id="condRTop" offset="0" stop-color="#888"/><stop id="condRBot" offset="1" stop-color="#888"/>
    </linearGradient>
    <linearGradient id="lwzCondWater" x1="0" y1="0" x2="0" y2="1">
      <stop id="condWTop" offset="0" stop-color="#888"/><stop id="condWBot" offset="1" stop-color="#888"/>
    </linearGradient>
    <linearGradient id="lwzFire" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#ff3d00"/><stop offset=".6" stop-color="#ff9100"/><stop offset="1" stop-color="#ffd54f"/>
    </linearGradient>
  </defs>

  <!-- header -->
  <text class="title" x="20" y="38">${c.title ?? T("LWZ heat pump")}</text>
  <foreignObject x="${Number(c.header_x ?? 300)}" y="2" width="${1355 - Number(c.header_x ?? 300)}" height="58">
    <div xmlns="http://www.w3.org/1999/xhtml" class="hdr" id="hdr"><span class="chips" id="chips"></span>${this._headerHtml()}</div>
  </foreignObject>
  <text id="statusline" class="t" x="20" y="64"></text>

  <!-- outside -->
  <rect class="box" x="16" y="90" width="158" height="200" rx="12"/>
  <text class="tl" x="95" y="116" text-anchor="middle">${T("Outside")}</text>
  ${lwzVal("outside", 95, 162, "tbb")}
  ${lwzVal("outside_f", 95, 186, "ts")}
  <g id="airg">
    <path class="air" d="M130,220 H192"/><path class="air" d="M130,248 H192"/><path class="air" d="M130,276 H192"/>
  </g>
  <text class="ts" x="30" y="240">${T("HP fan")}</text>
  ${lwzFan("fanMainG", "fan_main", 106, 251, 14)}
  ${lwzVal("fan_main", 30, 262, "t", "start")}

  <!-- ventilation -->
  <g class="${hide(c.ventilation)}">
    <rect class="box" x="16" y="305" width="158" height="118" rx="12"/>
    <text class="tl" x="95" y="330" text-anchor="middle">${T("Ventilation")}</text>
    ${lwzFan("fanInG", "fan_in", 37, 357, 10)}
    ${lwzFan("fanOutG", "fan_out", 37, 387, 10)}
    <text class="ts" x="54" y="362">${T("supply")}</text>${lwzVal("fan_in", 160, 362, "t", "end")}
    <text class="ts" x="54" y="392">${T("exhaust")}</text>${lwzVal("fan_out", 160, 392, "t", "end")}
  </g>

  <!-- refrigerant pipes -->
  ${lwzPipe("p_suction", "M250,125 H285 V170 H310", { ref: true })}
  ${lwzPipe("p_hotgas", "M410,170 H440 V125 H470", { ref: true })}
  ${lwzPipe("p_liquid", "M470,405 H418", { ref: true })}
  ${lwzPipe("p_exp", "M362,405 H250", { ref: true })}

  <!-- evaporator -->
  <text class="tl" x="225" y="100" text-anchor="middle">${T("Evaporator")}</text>
  <rect class="unit" x="200" y="110" width="50" height="320" rx="6"/>
  <!-- finned air coil: vertical fins across the airflow, refrigerant tube
       snaking upwards from the expansion valve (bottom) to the compressor (top) -->
  ${evapFins}
  <rect id="evapTint" x="200" y="110" width="50" height="320" rx="6" fill="#bfe6ff" opacity="0"/>
  <path id="evapCoil" d="${evapCoil}" fill="none" stroke="url(#lwzEvapRef)" stroke-width="4" stroke-linejoin="round"/>
  <g id="evapCoilG" class="pipeg ref"><path class="dash" d="${evapCoil}"/></g>
  ${lwzVal("evap", 225, 456, "t")}
  ${lwzVal("p_nd", 225, 476, "ts")}
  <text id="defrostTxt" class="t defrost-on hidden" x="225" y="270" text-anchor="middle" fill="#29b6f6" transform="rotate(-90 225 270)">${T("❄ DEFROST")}</text>

  <g transform="translate(-50,0)">
  <!-- compressor -->
  <text class="tl" x="410" y="104" text-anchor="middle">${T("Compressor")}</text>
  <g id="compg" data-e="compressor" class="v"><title>${T("compressor")}</title>
    <circle class="unit" cx="410" cy="170" r="50"/>
    <g class="rotor">
      <circle cx="410" cy="170" r="32" fill="none" stroke="var(--secondary-text-color)" stroke-width="2" stroke-dasharray="6 5"/>
      <path d="M410,170 L410,142 M410,170 L434,184 M410,170 L386,184" stroke="var(--primary-text-color)" stroke-width="5" stroke-linecap="round"/>
    </g>
    <circle id="compLed" cx="452" cy="132" r="7" fill="#777"/>
  </g>
  <text class="ts" x="410" y="245" text-anchor="middle">${T("hot gas")}</text>
  ${lwzVal("hot_gas", 410, 266, "t")}
  ${lwzVal("pel_c", 410, 296, "tb", "middle", "pel")}
  <text id="v_cop_c" data-e="cop" class="tb v" x="410" y="326" text-anchor="middle">--</text>

  <!-- expansion valve -->
  <path d="M412,392 L468,418 L468,392 L412,418 Z" class="unit"/>
  <text class="ts" x="440" y="442" text-anchor="middle">${T("expansion")}</text>

  </g>

  <!-- everything from the condenser rightwards: shifted 100 left -->
  <g transform="translate(-100,0)">
  <!-- condenser -->
  <text class="tl" x="595" y="100" text-anchor="middle">${T("Condenser")}</text>
  <!-- counterflow heat exchanger: refrigerant in at the top (hot gas), out at
       the bottom (liquid); heating water in at the bottom (return), out at the top (flow) -->
  <rect class="unit" x="570" y="110" width="50" height="320" rx="6"/>
  <rect id="condTint" x="570" y="110" width="50" height="320" rx="6" fill="url(#lwzCondWater)" opacity=".3"/>
  <g id="condWaterG" class="pipeg"><path class="dash" d="M596,422 V118"/></g>
  <path id="condCoil" d="${condCoil}" fill="none" stroke="url(#lwzCondRef)" stroke-width="4" stroke-linejoin="round"/>
  <g id="condCoilG" class="pipeg ref"><path class="dash" d="${condCoil}"/></g>
  ${lwzVal("condenser", 595, 456, "t")}
  ${lwzVal("p_hd", 595, 476, "ts")}

  <!-- ===== water side ===== -->
  <!-- heating flow: node -> circulation pump -> riser -> floors -->
  ${lwzPipe("w_cond", "M620,140 H660")}
  ${lwzPipe("w_boost", "M720,140 H780")}
  ${lwzPipe("w_hc0", "M780,140 H831")}
  ${lwzPipe("w_hc", "M859,140 H975 V365")}
  ${lwzPipe("w_hc_mid", "M975,365 V485")}
  ${lwzPipe("w_hc_low", "M975,485 V615")}
  ${lwzPipe("w_up", "M975,365 H1400 V379")}
  ${lwzPipe("w_gr", "M975,615 H1400 V629")}
  <!-- heating return: floors -> riser -> main -> solar HX -> condenser -->
  ${lwzPipe("w_ret_up", "M1400,379 H950 V540", { gap: true })}
  ${lwzPipe("w_ret_gr", "M1400,629 H950 V540", { gap: true })}
  ${lwzPipe("w_ret_j", "M950,540 V500")}
  ${lwzPipe("w_ret_hc", "M950,500 H790 V410")}
  ${lwzPipe("w_ret", "M790,410 H775")}
  ${lwzPipe("w_ret2", "M715,410 H620")}
  <!-- DHW coil branch -->
  ${lwzPipe("w_coil0", "M780,140 V188")}
  <!-- cylinder -->
  <text class="tl" x="865" y="177" text-anchor="middle">${T("Hot water")} <tspan style="text-transform:none">200 l</tspan></text>
  <rect x="800" y="185" width="130" height="240" rx="24" fill="url(#lwzTank)" opacity=".35"/>
  <rect class="outline" x="800" y="185" width="130" height="240" rx="24"/>
  ${lwzPipe("w_coil", coil)}
  ${lwzPipe("w_coil_ret", "M830,410 H790")}
  ${lwzVal("dhw", 865, 235, "tb")}
  ${lwzVal("dhw_set", 865, 255, "ts")}
  ${lwzVal("dhw_op_mode", 865, 271, "ts", "middle")}
  ${lwzPipe("w_dhwout", "M930,215 H948 V226", { thin: true })}
  <g data-e="dhw" class="v">
    <path d="M942,215 V203 M934,201 H950" stroke="var(--secondary-text-color)" stroke-width="3" stroke-linecap="round" fill="none"/>
    <circle cx="942" cy="215" r="5" class="unit"/>
  </g>

  ${lwzPump("pump20", "hc_pump", 845, 140)}
  <text class="ts" x="845" y="122" text-anchor="middle">${T("HC pump")}</text>
  ${lwzPump("pump17", "dhw_pump", 780, 204)}
  <text class="ts" x="766" y="236" text-anchor="end">${T("DHW pump")}</text>
  ${lwzVal("flow", 760, 186, "t", "end")}
  <text class="ts" x="760" y="168" text-anchor="end">${T("flow")}</text>
  <text class="ts" x="668" y="380" text-anchor="middle">${T("return")}</text>
  ${lwzVal("ret", 668, 399, "t", "middle")}

  <!-- booster heater -->
  <text class="tl" x="690" y="102" text-anchor="middle">${T("Booster")}</text>
  <rect class="unit" x="660" y="112" width="60" height="56" rx="6"/>
  <rect id="b1" data-e="boost1" class="v" x="670" y="122" width="10" height="36" rx="2" fill="#777"/>
  <rect id="b2" data-e="boost2" class="v" x="685" y="122" width="10" height="36" rx="2" fill="#777"/>
  <rect id="b3" data-e="boost3" class="v" x="700" y="122" width="10" height="36" rx="2" fill="#777"/>

  <!-- solar: collectors on the roof, loop down outside the house to the
       solar heat exchanger in the return line -->
  <g class="${hide(c.solar)}">
    ${lwzPipe("s_loop", "M1390,124 H1452 V724 H760 V425 M730,425 V712 H1440 V134 H1390", { thin: true })}
    <!-- solar plate heat exchanger: collector fluid (zigzag) heats the heating return passing through the box -->
    <rect class="unit" x="715" y="395" width="60" height="30" rx="4"/>
    <rect id="solarHxTint" x="715" y="395" width="60" height="30" rx="4" fill="#888" opacity=".3"/>
    <g id="solarHxWaterG" class="pipeg"><path class="dash" d="M775,410 H715"/></g>
    <path id="solarHxCoil" d="M730,425 V418 L736,401 L742,419 L748,401 L754,419 L760,401 V425" fill="none" stroke="#888" stroke-width="3" stroke-linejoin="round"/>
    <g id="solarHxCoilG" class="pipeg thin"><path class="dash" d="M730,425 V418 L736,401 L742,419 L748,401 L754,419 L760,401 V425"/></g>
    <text class="ts" x="745" y="388" text-anchor="middle">${T("solar HX")}</text>
    ${lwzPump("solarPumpG", "solar_pump", 760, 590, 11)}
    <text class="ts" x="775" y="587">${T("solar")}</text><text class="ts" x="775" y="601">${T("pump")}</text>
    <path class="unit" d="M1250,96 L1390,133 L1390,119 L1250,82 Z"/>
    <path d="M1285,105 L1285,91 M1320,114 L1320,100 M1355,124 L1355,110" stroke="var(--secondary-text-color)" stroke-width="1.2"/>
    ${lwzVal("collector", 1330, 86, "t", "middle")}
    <text id="solarTxt" class="ts" x="1330" y="68" text-anchor="middle">${T("collectors")}</text>
  </g>
  <g class="${hide(!c.solar)}">${lwzPipe("w_ret_ns", "M775,410 H715")}</g>

  <!-- DHW preheat tank (fireplace surplus), cold water line -->
  <g class="${hide(c.preheat_tank)}">
    ${lwzPipe("w_cold", "M865,548 V425", { thin: true, gap: true })}
    <rect id="preTank" x="815" y="548" width="100" height="104" rx="16" fill="#888" opacity=".25"/>
    <rect id="preOutline" class="outline" x="815" y="548" width="100" height="104" rx="16"/>
    <text class="tl" x="865" y="596" text-anchor="middle">${T("preheat")}</text>
    <text class="ts" x="865" y="612" text-anchor="middle">${c.preheat_volume ? `${lwzEsc(c.preheat_volume)} l` : ""}</text>
    ${lwzVal("preheat", 865, 636, "ts")}
    ${lwzPipe("w_mains", "M865,686 V652", { thin: true })}
    <path d="M853,689 H877" stroke="var(--secondary-text-color)" stroke-width="3" stroke-linecap="round"/>
    <text class="ts" x="884" y="684">${T("cold water in")}</text>
    <g class="${hide(c.fireplace)}">${lwzPipe("f_pre", "M1325,602 V636 H915 M915,646 H1355 V602", { thin: true, gap: true })}</g>
  </g>
  <!-- no preheat tank: cold water straight into the cylinder -->
  <g class="${hide(!c.preheat_tank)}">
    ${lwzPipe("w_mains_direct", "M865,478 V425", { thin: true })}
    <path d="M853,481 H877" stroke="var(--secondary-text-color)" stroke-width="3" stroke-linecap="round"/>
    <text class="ts" x="852" y="476" text-anchor="end">${T("cold water in")}</text>
  </g>

  <!-- house -->
  <path class="outline" d="M990,150 L1210,92 L1430,150"/>
  <rect class="outline" x="1000" y="148" width="420" height="500"/>
  <line x1="1000" x2="1420" y1="392" y2="392" stroke="var(--secondary-text-color)" stroke-width="2"/>
  <text class="ts ${hide(c.entities.feels)}" x="1210" y="140" text-anchor="middle">${T("indoor avg")} <tspan id="v_feels" data-e="feels" class="v" fill="var(--primary-text-color)" font-size="17" font-weight="500">--</tspan><tspan id="targetTxt" dx="8"></tspan></text>
  <g class="${hide(c.entities.upper)}">
    <text class="tl" x="1015" y="182">${c.house_labels.upper ?? T("Upstairs")}</text>
    ${lwzVal("upper", 1015, 220, "tbb", "start")}
  </g>
  <text class="ts" x="1230" y="182">${T("LWZ room sensor")}</text>
  ${lwzVal("rc", 1230, 202, "t", "start")}
  <text class="ts" x="1230" y="232">${T("room setpoint")}</text>
  ${lwzVal("room_set", 1230, 252, "t", "start")}
  <g class="${hide(c.entities.ground)}">
    <text class="tl" x="1015" y="422">${c.house_labels.ground ?? T("Ground floor")}</text>
    ${lwzVal("ground", 1015, 460, "tbb", "start")}
  </g>

  <!-- fireplace -->
  <g id="fireg" class="fireoff ${hide(c.fireplace)}">
    <path class="hotair" d="M1400,560 V300"/>
    <text class="ts ${hide(c.entities.fire_fan)}" x="1405" y="290" text-anchor="end" id="fanTxt" data-e="fire_fan" style="cursor:pointer">${T("fan")}</text>
    ${lwzPipe("f_out", "M1340,510 V485 H975")}
    ${lwzPipe("f_ret", "M950,540 H1300", { gap: true })}
    <path class="unit" d="M1208,475 L1232,495 L1232,475 L1208,495 Z"/>
    <text class="ts" x="1220" y="468" text-anchor="middle" id="mixTxt">mix</text>
    ${lwzPump("firePumpG", "fire_pump", 1340, 498, 11)}
    <rect class="unit" x="1300" y="510" width="80" height="92" rx="4"/>
    <rect x="1310" y="538" width="60" height="56" rx="3" fill="#222" opacity=".85"/>
    <g data-e="fire_burning" class="v">
      <path class="flame"    d="M1327,594 C1319,578 1331,568 1327,552 C1339,564 1343,580 1335,594 Z" fill="url(#lwzFire)"/>
      <path class="flame f2" d="M1337,594 C1331,574 1347,564 1343,546 C1359,562 1359,580 1351,594 Z" fill="url(#lwzFire)"/>
      <path class="flame f3" d="M1349,594 C1347,580 1359,572 1357,558 C1367,570 1367,584 1361,594 Z" fill="url(#lwzFire)"/>
    </g>
    <g class="${hide(c.entities.fire_water)}">${lwzVal("fire_water", 1340, 530, "ts", "middle")}</g>
  </g>

  </g>

  <!-- stats panel -->
  <rect class="box" x="16" y="505" width="594" height="168" rx="12"/>
  <text class="tl" x="32" y="530">${T("Now")}</text>
  <text class="ts" x="32" y="555">${T("electric")}</text>${lwzVal("pel", 160, 555, "t", "end")}
  <text class="ts" x="32" y="579">${T("heat")}</text>${lwzVal("qc", 160, 579, "t", "end")}
  <text class="ts" x="32" y="603">COP</text><text id="v_cop" data-e="cop" class="t v" x="160" y="603" text-anchor="end">--</text>

  <text class="tl" x="184" y="530">${T("Heating today")}</text>
  <text class="ts" x="184" y="555">${T("electric")}</text>${lwzVal("el_hc_day", 312, 555, "t", "end")}
  <text class="ts" x="184" y="579">${T("heat")}</text>${lwzVal("heat_hc_day", 312, 579, "t", "end")}
  <text class="ts" x="184" y="603">COP</text><text id="v_cop_hc" data-e="cop_hc_day" class="t v" x="312" y="603" text-anchor="end">--</text>
  <text class="ts" x="184" y="627">${T("recovered")}</text>${lwzVal("recovered_day", 312, 627, "t", "end")}

  <text class="tl" x="334" y="530">${T("DHW today")}</text>
  <text class="ts" x="334" y="555">${T("electric")}</text>${lwzVal("el_dhw_day", 452, 555, "t", "end")}
  <text class="ts" x="334" y="579">${T("heat")}</text>${lwzVal("heat_dhw_day", 452, 579, "t", "end")}
  <text class="ts" x="334" y="603">COP</text><text id="v_cop_dhw" data-e="cop_dhw_day" class="t v" x="452" y="603" text-anchor="end">--</text>

  <!-- heat_set/heat_temp are the controlled heating-circuit values, not the flow:
       actual = P19 share of flow + rest of return -->
  <text class="tl" x="474" y="530">${T("HC temp")}</text>
  <text class="ts" x="474" y="555">${T("target")}</text>${lwzVal("heat_set", 594, 555, "t", "end")}
  <text class="ts" x="474" y="579">${T("actual")}</text>${lwzVal("heat_temp", 594, 579, "t", "end")}
  <text id="hcMix" class="ts v" data-e="flow_prop" x="594" y="627" font-size="10.5" text-anchor="end"></text>
  <g class="${hide(c.fireplace && c.entities.logs_today)}">
    <text class="ts" x="474" y="603">${T("logs today")}</text><text id="v_logs" class="t v" data-e="logs_today" x="594" y="603" text-anchor="end">--</text>
  </g>
  <text id="updated" class="ts" x="594" y="652" text-anchor="end" opacity=".7"></text>

  <!-- legend -->
  <g>
    <path d="M24,700 H58" stroke="hsl(15,78%,50%)" stroke-width="6" stroke-linecap="round"/>
    <path d="M24,700 H58" stroke="rgba(0,0,0,.6)" stroke-width="2.5" stroke-dasharray="11 5"/>
    <text class="ts" x="66" y="704">${T("refrigerant (R407C)")}</text>
    <path d="M200,700 H234" stroke="hsl(130,78%,48%)" stroke-width="9" stroke-linecap="round"/>
    <path d="M200,700 H234" stroke="rgba(255,255,255,.75)" stroke-width="3" stroke-dasharray="2 16" stroke-linecap="round"/>
    <text class="ts" x="242" y="704">${T("heating water")}</text>
    <path d="M346,700 H380" stroke="var(--secondary-text-color)" stroke-width="3.5" stroke-linecap="round" opacity=".5"/>
    <text class="ts" x="388" y="704">${T("no flow")}</text>
  </g>
</svg></div>
</ha-card>`;

    // more-info on click
    this.shadowRoot.querySelectorAll("[data-e]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        let key = el.dataset.e;
        const copFallback = { cop: "pel", cop_hc_day: "el_hc_day", cop_dhw_day: "el_dhw_day" };
        if (copFallback[key] && !this._st(key)) key = copFallback[key];
        const entityId = this._config.entities[key];
        if (!entityId) return;
        this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } }));
      });
    });
    // operating mode dropdown
    this._bindHeader();
    const sel = this.shadowRoot.getElementById("opMode");
    if (sel) sel.addEventListener("change", async () => {
      const entity_id = this._config.entities.op_mode;
      const option = sel.value, prev = this._str("op_mode");
      if (!entity_id || option === prev) return;
      const risky = ["standby", "manual", "emergency"];
      if (risky.includes(option) && !window.confirm(this._t('Switch the LWZ to "{v}"?', { v: this._t(LWZ_MODE_LABELS[option] || option) }))) {
        sel.value = prev; return;
      }
      sel.disabled = true;
      try { await this._hass.callService("select", "select_option", { entity_id, option }); }
      catch (e) { sel.value = prev; console.warn("lwz-schematic-card: operating mode change failed", e); }
      finally { sel.disabled = false; }
    });
    this._built = true;
  }

  // ---------- header items ----------
  _items() {
    const c = this._config;
    if (Array.isArray(c.header_items)) return c.header_items.filter((it) => it && typeof it === "object");
    return c.mode_control ? [{ type: "op_mode" }] : [];
  }
  _itemType(it) {
    if (it.type === "op_mode" || it.type === "button") return it.type;
    return "entity";
  }
  _headerHtml() {
    return this._items().map((it, i) => {
      const type = this._itemType(it);
      if (type === "op_mode") {
        return `<div class="modebox"><span>${lwzEsc(it.name ?? this._t("operating mode"))}</span><select id="opMode"></select></div>`;
      }
      const icon = it.icon ? `<ha-icon icon="${lwzEsc(it.icon)}"></ha-icon>` : "";
      if (type === "button") {
        return `<button type="button" class="hbtn" id="hi_${i}" data-hi="${i}">${icon}<span class="hname" id="hn_${i}"></span></button>`;
      }
      return `<div class="hitem" id="hi_${i}" data-hi="${i}" role="button" tabindex="0">${icon}<span class="hname" id="hn_${i}"></span><span class="hval" id="hv_${i}"></span></div>`;
    }).join("");
  }
  _bindHeader() {
    this.shadowRoot.querySelectorAll("[data-hi]").forEach((el) => {
      const it = this._items()[Number(el.dataset.hi)];
      if (!it) return;
      let timer = null, held = false;
      const start = () => { held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; this._action(it, it.hold_action || { action: "more-info" }); }, 550); };
      const cancel = () => clearTimeout(timer);
      el.addEventListener("pointerdown", start);
      ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => el.addEventListener(ev, cancel));
      el.addEventListener("contextmenu", (ev) => ev.preventDefault());
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (held) { held = false; return; }
        const def = this._itemType(it) === "button" && it.entity ? { action: "toggle" } : { action: "more-info" };
        this._action(it, it.tap_action || def);
      });
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); el.click(); } });
    });
  }
  async _action(it, act) {
    const a = act?.action || "none";
    const entityId = act.entity || it.entity;
    if (a === "none") return;
    if (act.confirmation) {
      const txt = typeof act.confirmation === "object" && act.confirmation.text ? act.confirmation.text
        : this._t("Run \"{v}\"?", { v: it.name || entityId || "" });
      if (!window.confirm(txt)) return;
    }
    try {
      if (a === "more-info") {
        if (entityId) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } }));
      } else if (a === "toggle") {
        if (entityId) await this._hass.callService("homeassistant", "toggle", { entity_id: entityId });
      } else if (a === "perform-action" || a === "call-service") {
        const svc = act.perform_action || act.service || "";
        const [domain, service] = svc.split(".", 2);
        if (!domain || !service) return;
        await this._hass.callService(domain, service, { ...(act.data || act.service_data || {}) }, act.target);
      } else if (a === "navigate" && act.navigation_path) {
        history.pushState(null, "", act.navigation_path);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      } else if (a === "url" && act.url_path) {
        window.open(act.url_path, act.new_tab === false ? "_self" : "_blank");
      }
    } catch (e) {
      console.warn("lwz-schematic-card: header action failed", e);
    }
  }
  _entityValue(id) {
    const st = this._hass.states[id];
    if (!st) return "--";
    if (st.state === "unavailable" || st.state === "unknown") return "--";
    if (typeof this._hass.formatEntityState === "function") {
      try { return this._hass.formatEntityState(st); } catch (e) { /* fall through */ }
    }
    const v = parseFloat(st.state);
    const u = st.attributes.unit_of_measurement || "";
    if (Number.isNaN(v)) return st.state;
    return `${this._n(v, Number.isInteger(v) ? 0 : 1)}${u ? " " + u : ""}`;
  }
  _updateHeader() {
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._items().forEach((it, i) => {
      const type = this._itemType(it);
      if (type === "op_mode") return;
      const st = it.entity ? this._hass.states[it.entity] : undefined;
      const name = it.name ?? (type === "button" && !st ? "" : (st?.attributes.friendly_name ?? it.entity ?? ""));
      const nEl = $(`hn_${i}`);
      if (nEl && nEl.textContent !== name) nEl.textContent = name;
      if (type === "button") {
        const on = !!st && ["on", "active", "open", "playing", "home"].includes(st.state);
        $(`hi_${i}`)?.classList.toggle("on", on);
      } else {
        const vEl = $(`hv_${i}`);
        const val = it.entity ? this._entityValue(it.entity) : "";
        if (vEl && vEl.textContent !== val) vEl.textContent = val;
      }
      const el = $(`hi_${i}`);
      const title = it.entity || "";
      if (el && el.title !== title) el.title = title;
    });
  }

  // ---------- update ----------
  _setText(k, text) {
    const el = this.shadowRoot.getElementById(`v_${k}`);
    if (el && el.textContent !== text) el.textContent = text;
  }
  _fmt(key, digits = 1, unitOverride) {
    const s = this._st(key);
    if (!s) return "--";
    const v = parseFloat(s.state);
    if (Number.isNaN(v)) return s.state === "unavailable" || s.state === "unknown" ? "--" : s.state;
    const u = unitOverride !== undefined ? unitOverride : (s.attributes.unit_of_measurement || "");
    return `${this._n(v, digits)}${u ? (u === "%" ? "" : " ") + u : ""}`;
  }
  _kwh(key) {
    const v = this._num(key);
    if (v === null) return "--";
    const u = (this._st(key).attributes.unit_of_measurement || "").toLowerCase();
    const kwh = u === "wh" ? v / 1000 : v;
    return `${this._n(kwh, 1)} kWh`;
  }
  // flowing: animate; temp: colour (null -> grey/stale)
  _pipe(id, temp, flowing, scale = "water") {
    const g = this.shadowRoot.getElementById(id);
    if (!g) return;
    const col = lwzTempColor(temp, scale);
    g.classList.toggle("stale", col === null);
    if (col) g.querySelectorAll(".pipe").forEach((p) => p.setAttribute("stroke", col));
    g.classList.toggle("flowing", !!flowing);
  }

  _update() {
    if (!this._config || !this._hass) return;
    const lang = String(this._hass.locale?.language || this._hass.language || "en").split("-")[0].toLowerCase();
    if (lang !== this._lang) { this._lang = lang; this._built = false; }
    if (!this._built) this._build();
    const $ = (id) => this.shadowRoot.getElementById(id);
    const c = this._config;

    const comp = this._on("compressor");
    const defrost = this._on("defrost") || this._on("defrost_raw");
    const dhwMode = this._on("dhw_mode");
    const hcMode = this._on("hc_mode");
    const hcPump = this._on("hc_pump") || this._on("hc_pump2");
    const dhwPump = this._on("dhw_pump") || (comp && dhwMode);
    const boost = [this._on("boost1"), this._on("boost2"), this._on("boost3")];
    const solarPump = c.solar && this._on("solar_pump");
    const firePump = c.fireplace && this._on("fire_pump");
    const burning = c.fireplace && (firePump || this._on("fire_burning") || this._on("fire_hold"));
    const fireFan = this._on("fire_fan");

    const tEvap = this._num("evap");
    const tHot = this._num("hot_gas");
    const tCond = this._num("condenser");
    const tFlow = this._num("flow");
    const tRet = this._num("ret");
    const tDhw = this._num("dhw");
    const tColl = this._num("collector");
    const tFire = this._num("fire_water");
    const tPre = this._num("preheat");
    const mixLimit = c.fire_mix_limit;

    // --- texts
    this._setText("outside", this._fmt("outside"));
    const of = this._num("outside_f");
    this._setText("outside_f", of === null ? "" : this._t("filtered {v} °C", { v: this._n(of, 1) }));
    this._setText("fan_main", this._fmt("fan_main", 0, "%"));
    this._setText("fan_in", this._fmt("fan_in", 0, "%"));
    this._setText("fan_out", this._fmt("fan_out", 0, "%"));
    // Fan icons: spinning while the drive level is above 0; the measured
    // speed (Hz) only scales the animation (12/Hz s per turn, clamped).
    for (const [g, k] of [["fanMainG", "fan_main"], ["fanInG", "fan_in"], ["fanOutG", "fan_out"]]) {
      const el = this.shadowRoot.getElementById(g);
      if (!el) continue;
      const pw = this._num(k), hz = this._num(`${k}_hz`);
      const on = (pw || 0) > 0 || (pw === null && (hz || 0) > 0);
      el.classList.toggle("fanspin", on);
      if (on) {
        const dur = hz ? 12 / hz : 40 / Math.max(pw || 1, 1);
        el.style.setProperty("--spin", `${Math.min(2.5, Math.max(0.35, dur)).toFixed(2)}s`);
      }
    }
    this._setText("evap", this._fmt("evap"));
    this._setText("p_nd", `LP ${this._fmt("p_nd", 1)}`);
    this._setText("condenser", this._fmt("condenser"));
    this._setText("p_hd", `HP ${this._fmt("p_hd", 1)}`);
    this._setText("hot_gas", this._fmt("hot_gas"));
    this._setText("pel_c", comp ? this._fmt("pel", 0) : this._t("off"));
    this._setText("flow", this._fmt("flow"));
    this._setText("ret", this._fmt("ret"));
    this._setText("dhw", this._fmt("dhw"));
    this._setText("dhw_set", this._t("set {v}", { v: this._fmt("dhw_set") }));
    this._setText("dhw_op_mode", this._str("dhw_op_mode") || "");
    this._setText("collector", this._fmt("collector"));
    this._setText("preheat", this._st("preheat") ? this._fmt("preheat") : "");
    this._setText("feels", this._fmt("feels"));
    {
      const tgt = this._roomTarget(), band = Number(c.room_band), y = this._num("feels");
      const tt = $("targetTxt"), fe = $("v_feels");
      if (tgt === null) { tt.textContent = ""; fe.setAttribute("fill", "var(--primary-text-color)"); }
      else {
        tt.textContent = this._t("target {t} ±{b}", { t: this._n(tgt, 1), b: this._n(band, 1) });
        const col = y === null ? "var(--primary-text-color)" : y < tgt - band ? "#4fc3f7" : y > tgt + band ? "#ff9800" : "#66bb6a";
        fe.setAttribute("fill", col);
      }
    }
    this._setText("upper", this._fmt("upper"));
    this._setText("ground", this._fmt("ground"));
    this._setText("rc", this._fmt("rc"));
    this._setText("room_set", this._fmt("room_set"));
    this._setText("fire_water", this._fmt("fire_water"));
    this._setText("pel", this._fmt("pel", 0));
    this._setText("qc", this._fmt("qc", 0));
    this._setText("el_hc_day", this._kwh("el_hc_day"));
    this._setText("heat_hc_day", this._kwh("heat_hc_day"));
    this._setText("el_dhw_day", this._kwh("el_dhw_day"));
    this._setText("heat_dhw_day", this._kwh("heat_dhw_day"));
    this._setText("recovered_day", this._kwh("recovered_day"));
    this._setText("heat_set", this._fmt("heat_set"));
    this._setText("heat_temp", this._fmt("heat_temp"));
    {
      const fp = this._num("flow_prop");
      $("hcMix").textContent = fp === null ? "" : this._t("actual = {a}% flow + {b}% ret.", { a: fp.toFixed(0), b: (100 - fp).toFixed(0) });
    }
    const logs = this._num("logs_today"), lfc = this._num("logs_fc");
    this._setText("logs", `${logs === null ? "--" : logs}${lfc === null ? "" : ` / ~${lfc}`}`);
    $("solarTxt").textContent = this._t(solarPump ? "solar pump on" : "collectors");
    $("solarPumpG").classList.toggle("running", solarPump);
    $("solarHxCoil").setAttribute("stroke", lwzTempColor(tColl) || "#888");
    $("solarHxCoil").setAttribute("opacity", solarPump ? "1" : ".45");
    $("solarHxCoilG").classList.toggle("flowing", solarPump);
    $("solarHxWaterG").classList.toggle("flowing", hcPump || dhwPump);
    $("solarHxTint").setAttribute("fill", ((hcPump || dhwPump) && lwzTempColor(tRet)) || "#888");
    $("mixTxt").textContent = this._t("mix ≤{v}°", { v: mixLimit });

    const cop = (q, p) => (q !== null && p !== null && p > 0 && q > 0 ? this._n(q / p, 1) : "--");
    this._setText("cop", defrost ? this._t("defrost") : cop(this._num("qc"), comp ? this._num("pel") : null));
    const copNow = defrost ? this._t("defrost") : cop(this._num("qc"), comp ? this._num("pel") : null);
    $("v_cop_c").textContent = comp ? (copNow === "--" ? "" : (defrost ? this._t("defrost") : `COP ${copNow}`)) : "";
    this._setText("cop_hc", cop(this._num("heat_hc_day"), this._num("el_hc_day")));
    this._setText("cop_dhw", cop(this._num("heat_dhw_day"), this._num("el_dhw_day")));

    let mode = "idle";
    if (defrost) mode = "defrost";
    else if (comp && dhwMode) mode = "heating hot water";
    else if (comp) mode = "heating floors";
    else if (hcPump) mode = "circulating";
    mode = this._t(mode);
    if (comp) mode += this._t(" (compressor {v})", { v: this._fmt("pel", 0) });

    // header chips
    const chips = [];
    const chip = (txt, col) => `<span class="hchip"><i style="color:${col}">●</i>${lwzEsc(txt)}</span>`;
    const all = c.status_chips === "all";
    const season = this._str("season");
    if (season && (all || season !== "winter")) chips.push(chip(this._t(season), season === "winter" ? "#4fc3f7" : "#ffb300"));
    const hcm = this._str("hc_op_mode");
    if (hcm && (all || hcm !== "normal")) chips.push(chip(this._t("HC {v}", { v: hcm }), all ? "#90a4ae" : "#ffb300"));
    const opm = this._str("op_mode");
    if (opm && !this._items().some((it) => it.type === "op_mode") && (all || opm !== "automatic")) chips.push(chip(opm, all ? "#90a4ae" : "#ffb300"));
    // keep the dropdown in sync (unless the user is in the middle of choosing)
    const sel = $("opMode"), opSt = this._st("op_mode");
    if (sel && opSt && this.shadowRoot.activeElement !== sel && !sel.disabled) {
      const opts = opSt.attributes.options || [];
      const key = `${this._lang}:${opts.join("|")}`;
      if (sel.dataset.opts !== key) {
        sel.innerHTML = opts.map((o) => `<option value="${o}">${this._t(LWZ_MODE_LABELS[o] || o)}</option>`).join("");
        sel.dataset.opts = key;
      }
      if (sel.value !== opSt.state) sel.value = opSt.state;
      sel.style.borderColor = opSt.state === "automatic" ? "" : "#ffb300";
    }
    if (this._st("evu") && (all || !this._on("evu"))) chips.push(chip(this._t(this._on("evu") ? "EVU ok" : "EVU blocked"), this._on("evu") ? "#66bb6a" : "#ef5350"));
    const nf = this._num("faults");
    if (nf !== null && (all || nf > 0)) chips.push(chip(nf > 0 ? this._t("{n} fault(s)", { n: nf }) : this._t("no faults"), nf > 0 ? "#ef5350" : "#66bb6a"));
    const chipsEl = $("chips");
    const chipsHtml = chips.join("");
    if (chipsEl.innerHTML !== chipsHtml) chipsEl.innerHTML = chipsHtml;
    this._updateHeader();

    const status = [];
    status.push(mode);
    if (boost.some(Boolean)) status.push(this._t("booster stage {n}", { n: boost.lastIndexOf(true) + 1 }));
    if (this._on("ice")) status.push(this._t("ice monitor!"));
    if (burning) status.push(this._t(firePump ? "fireplace pump running" : "fireplace burning"));
    if (solarPump) status.push(this._t("solar pump running"));
    $("statusline").textContent = status.join("  ·  ");

    // --- refrigerant loop
    this._pipe("p_suction", tEvap, comp, "ref");
    this._pipe("p_hotgas", tHot, comp, "ref");
    this._pipe("p_liquid", tCond, comp, "ref");
    this._pipe("p_exp", tEvap === null ? null : tEvap - 4, comp, "ref");
    $("compg").classList.toggle("running", comp);
    $("compLed").setAttribute("fill", comp ? "#66bb6a" : "#777");
    // evaporator: refrigerant enters below evaporating temperature, leaves as gas
    $("evapRIn").setAttribute("stop-color", lwzTempColor(tEvap === null ? null : tEvap - 4, "ref") || "#888");
    $("evapROut").setAttribute("stop-color", lwzTempColor(tEvap, "ref") || "#888");
    $("evapCoil").setAttribute("opacity", comp ? "1" : ".45");
    $("evapCoilG").classList.toggle("flowing", comp);
    $("evapTint").setAttribute("opacity", defrost || this._on("ice") ? ".35" : "0");
    // condenser: refrigerant coil hot gas -> liquid, water side return -> flow
    $("condRTop").setAttribute("stop-color", lwzTempColor(tHot, "ref") || "#888");
    $("condRBot").setAttribute("stop-color", lwzTempColor(tCond, "ref") || "#888");
    $("condCoil").setAttribute("opacity", comp ? "1" : ".45");
    $("condCoilG").classList.toggle("flowing", comp);
    $("condWaterG").classList.toggle("flowing", hcPump || dhwPump);
    const lwzWater = hcPump || dhwPump;
    $("condWTop").setAttribute("stop-color", (lwzWater && lwzTempColor(tFlow)) || "#888");
    $("condWBot").setAttribute("stop-color", (lwzWater && lwzTempColor(tRet)) || "#888");
    $("defrostTxt").classList.toggle("hidden", !defrost);
    // Air through the evaporator is moved by the expelled-air (heat pump) fan;
    // the supply/extract fans only drive the ventilation side.
    $("airg").classList.toggle("airflow", comp || (this._num("fan_main") || 0) > 0);

    // --- water side
    // The flow sensor (B2) sits on the shared riser, so it describes
    // whichever branch is circulating: floors (pump 20) or coil (pump 17).
    const coilOnly = dhwPump && !hcPump;
    const anyLwz = hcPump || dhwPump;
    this._pipe("w_cond", tFlow, anyLwz);
    this._pipe("w_boost", tFlow, anyLwz);
    this._pipe("w_hc0", coilOnly ? null : tFlow, hcPump);
    this._pipe("w_coil0", dhwPump ? tFlow : null, dhwPump);
    this._pipe("w_coil", dhwPump ? tFlow : tDhw, dhwPump);
    this._pipe("w_coil_ret", dhwPump ? tRet : null, dhwPump);
    $("pump20").classList.toggle("running", hcPump);
    $("pump17").classList.toggle("running", dhwPump);

    // Floor circuit: driven by pump 20 and/or by the fireplace injecting
    // through its mixing valve (capped at fire_mix_limit).
    const fireFloor = firePump && tFire !== null ? Math.min(tFire, mixLimit) : null;
    let floorFlowT = null, floorRetT = null;
    if (hcPump) { floorFlowT = fireFloor !== null ? Math.max(tFlow ?? 0, fireFloor) : tFlow; floorRetT = tRet; }
    else if (firePump) { floorFlowT = fireFloor; floorRetT = null; }
    const floorFlowing = hcPump || firePump;
    // Riser from pump 20: top part (to the upper-floor tee) only carries
    // flow when pump 20 runs. The fireplace joins lower down (y 485), so with
    // only the fire running the middle part flows upwards to the upper floor.
    this._pipe("w_hc", hcPump ? tFlow : null, hcPump);
    const riserT = coilOnly && !firePump ? null : floorFlowT;
    this._pipe("w_hc_mid", riserT, floorFlowing);
    this.shadowRoot.getElementById("w_hc_mid").classList.toggle("rev", firePump && !hcPump);
    this._pipe("w_hc_low", riserT, floorFlowing);
    for (const id of ["w_up", "w_gr"]) this._pipe(id, coilOnly && !firePump ? null : floorFlowT, floorFlowing);
    for (const id of ["w_ret_up", "w_ret_gr"]) this._pipe(id, coilOnly && !firePump ? null : floorRetT, floorFlowing);
    // common return to condenser (through the solar exchanger)
    const retT = anyLwz ? tRet : null;
    // floor return up to where the DHW coil return joins: only with pump 20
    this._pipe("w_ret_hc", hcPump ? tRet : null, hcPump);
    this._pipe("w_ret_j", hcPump ? tRet : null, hcPump);
    this._pipe("w_ret", retT, anyLwz);
    this._pipe("w_ret2", retT, anyLwz);
    this._pipe("w_ret_ns", retT, anyLwz);
    this._pipe("s_loop", tColl, solarPump);
    $("s_loop").classList.toggle("faint", !solarPump);
    this._pipe("w_dhwout", tDhw, false);

    boost.forEach((b, i) => {
      const r = $(`b${i + 1}`);
      r.setAttribute("fill", b ? "#ff7043" : "#777");
      r.classList.toggle("on-glow", b);
    });

    // DHW cylinder gradient: top = dhw temp, bottom cooler
    $("tankTop").setAttribute("stop-color", lwzTempColor(tDhw) || "#888");
    $("tankBot").setAttribute("stop-color", lwzTempColor(tDhw === null ? null : tDhw - 12) || "#888");

    // preheat tank & cold water
    $("preTank").setAttribute("fill", lwzTempColor(tPre) || "#888");
    $("preOutline").setAttribute("stroke-dasharray", this._st("preheat") ? "" : "5 4");
    this._pipe("w_cold", tPre, false);
    this._pipe("w_mains", 10, false);
    this._pipe("w_mains_direct", 10, false);
    this._pipe("f_pre", tPre === null ? null : tPre, false);

    // fireplace
    const fireg = $("fireg");
    fireg.classList.toggle("burning", burning);
    fireg.classList.toggle("fireoff", !burning);
    fireg.classList.toggle("fanon", fireFan);
    $("firePumpG").classList.toggle("running", firePump);
    $("fanTxt").textContent = this._t(fireFan ? "fan on" : "fan off");
    this._pipe("f_out", firePump ? tFire : null, firePump);
    // the jacket sensor sits on the exit pipe and cools down when the pump stops
    const fw = $("v_fire_water");
    fw.setAttribute("opacity", firePump ? "1" : ".5");
    if (!firePump && tFire !== null) this._setText("fire_water", this._t("{v} °C · off", { v: tFire.toFixed(0) }));
    this._pipe("f_ret", firePump ? (tRet ?? null) : null, firePump);

    // data freshness: newest update among the LWZ's own entities
    const lastMs = ["clock", "flow", "ret", "compressor", "pel", "evap", "outside", "dhw"]
      .map((k) => this._st(k)).filter(Boolean)
      .map((st) => Date.parse(st.last_updated)).filter((t) => !Number.isNaN(t))
      .reduce((a, b) => Math.max(a, b), 0);
    const upd = $("updated");
    if (lastMs) {
      const lang = this._hass.locale?.language || this._hass.language || undefined;
      const ageMin = (Date.now() - lastMs) / 60000;
      const stale = ageMin > Number(c.stale_minutes);
      const hhmm = new Date(lastMs).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
      upd.textContent = stale ? this._t("⚠ LWZ data stale: last update {t} ({m} min ago)", { t: hhmm, m: Math.round(ageMin) }) : this._t("LWZ data: {t}", { t: hhmm });
      upd.setAttribute("fill", stale ? "#ff9800" : "var(--secondary-text-color)");
      upd.setAttribute("opacity", stale ? "1" : ".7");
    }
  }
}

customElements.define("lwz-schematic-card", LWZSchematicCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "lwz-schematic-card",
  name: "LWZ Schematic Card",
  description: "Animated system schematic of a Stiebel Eltron / Tecalor LWZ SOL heat pump with live sensor values.",
  preview: false,
});
