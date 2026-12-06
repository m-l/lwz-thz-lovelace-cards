// THZ Weekly Schedule Card
//
// Edits the comfort/day time windows for one program family (HC1 heating,
// HC2 heating, DHW hot water, or Fan ventilation) on a Stiebel Eltron /
// Tecalor LWZ/THZ heat pump managed by the `lwz-thz-403` integration --
// plus the Day/Night/Standby setpoint that each window switches between.
// A dropdown at the top of the card switches between families without
// touching the dashboard YAML.
//
// Important model note (see README): each slot below defines a COMFORT
// ("day") window. Any time NOT covered by a comfort window falls back to
// SETBACK ("night") automatically -- there is no separate "setback
// start/end" entity to edit. A slot may cross midnight by setting a start
// time later than its end time (e.g. 20:00 -> 02:00); this is native,
// documented Stiebel Eltron behaviour, not a workaround.
//
// Robustness (2026-12): the card can read every slot straight from the
// device (thz.read_raw_register, via each time entity's register_command
// attribute) -- on demand ("Read from device") and around every Apply (a
// pre-check before writing and a read-back afterwards). This matters
// because the integration only re-reads program registers periodically, so
// after an edit on the heat pump's own panel the entities can show stale
// times for a while. Unset slots (device value 0x80) are locked by default:
// on the LWZ 403 SOL tested (firmware 4.39) the device rejects a write into
// an unset slot ("register cannot be written over this interface"). Most
// likely it rejects the half-set slot that results, because the
// integration writes Start and End as two separate read-modify-writes
// (FHEM's 00_THZ always writes a slot as one "HH:MM--HH:MM" pair). So new
// slots are best created on the panel; set allow_create_slots: true to try
// anyway. Clearing a slot goes through the same half-set state, so it asks
// for confirmation first.
//
// With a thz integration that has thz.set_schedule_slot and
// thz.clear_schedule_slot, the card writes each changed slot's Start and
// End together in one device write instead (and clears both halves in one
// write), so unset slots are editable and the half-set state never occurs.
// The card detects the services at runtime and falls back to the
// per-field writes above when they're missing. An end time stored as 24:00
// (0x60) is shown as such, since <input type=time> can only display 00:00.
//
// Typing a time or a setpoint never writes to the device by itself -- it
// only stages a pending edit (dimmed/highlighted). Nothing is sent until
// "Apply"; "Discard" reverts all pending edits, whether they're times or
// setpoints.
//
// Each time field also has a small "x" button to clear its whole slot
// (both Start and End) back to the device's own "unset" state (equivalent
// to clearing that slot from the heat pump's own menu) -- a slot only
// makes sense as a Start+End pair, so clearing one half also clears the
// other. This goes through a dedicated `thz.clear_value` service rather
// than `time.set_value`, since Home Assistant's built-in service has no
// way to represent "no time" -- see README.
//
// The device only stores times as 15-minute increments, so a typed time is
// snapped to the nearest quarter-hour as soon as it's complete (see
// snapToQuarterHour()). Finishing one time field also moves focus straight
// to the next one in reading order (this slot's other half, then the next
// slot, then the next day), so filling in a whole week doesn't need a
// mouse click between every field.

const DAY_DEFS = [
  { key: "mo", label: "Mon" },
  { key: "tu", label: "Tue" },
  { key: "we", label: "Wed" },
  { key: "th", label: "Thu" },
  { key: "fr", label: "Fri" },
  { key: "sa", label: "Sat" },
  { key: "so", label: "Sun" },
];

const FAMILY_TITLES = {
  hc1: "HC1 Heating Schedule",
  hc2: "HC2 Heating Schedule",
  dhw: "DHW Schedule",
  fan: "Ventilation Schedule",
};

// Families offered by the in-card switcher. HC2 is intentionally left out
// of this list (per the integration's own default scope) but still works
// if you set `family: hc2` in YAML -- it just won't appear in the dropdown.
const SWITCHABLE_FAMILIES = ["hc1", "dhw", "fan"];

// The setpoint each family's comfort/setback windows switch between.
// `base` is the integration's internal register name -- run through the
// same slugging rule as the entity_id_style="fhem" naming (see slugify()
// below) to get the default entity_id, exactly like the time entities.
const FAMILY_SETPOINTS = {
  hc1: [
    { key: "day", label: "Day (comfort)", base: "p01RoomTempDayHC1" },
    { key: "night", label: "Night (setback)", base: "p02RoomTempNightHC1" },
    { key: "standby", label: "Standby", base: "p03RoomTempStandbyHC1" },
  ],
  hc2: [
    { key: "day", label: "Day (comfort)", base: "p01RoomTempDayHC2" },
    { key: "night", label: "Night (setback)", base: "p02RoomTempNightHC2" },
    { key: "standby", label: "Standby", base: "p03RoomTempStandbyHC2" },
  ],
  dhw: [
    { key: "day", label: "Day (comfort)", base: "p04DHWsetDayTemp" },
    { key: "night", label: "Night (setback)", base: "p05DHWsetNightTemp" },
    { key: "standby", label: "Standby", base: "p06DHWsetStandbyTemp" },
  ],
  fan: [
    { key: "day", label: "Day (comfort)", base: "p07FanStageDay" },
    { key: "night", label: "Night (setback)", base: "p08FanStageNight" },
    { key: "standby", label: "Standby", base: "p09FanStageStandby" },
  ],
};

function slugify(name) {
  // Mirrors the integration's fhem_style_object_id() slug algorithm
  // (entity_id_style.py): split only at a lowercase/digit-to-uppercase
  // boundary, replace anything else non-alphanumeric with "_", lowercase,
  // collapse repeated underscores.
  let s = String(name).trim();
  s = s.replace(/([a-z0-9])(?=[A-Z])/g, "$1_");
  s = s.replace(/[^0-9a-zA-Z]+/g, "_");
  s = s.toLowerCase();
  s = s.replace(/_+/g, "_").replace(/^_|_$/g, "");
  return s || "thz_entity";
}

function fmtTimeState(stateObj) {
  // Returns "HH:MM" or "" (unset/unknown/unavailable).
  if (!stateObj) return "";
  const s = stateObj.state;
  if (!s || s === "unknown" || s === "unavailable" || s === "none") return "";
  return s.slice(0, 5);
}

function snapToQuarterHour(hhmm) {
  // The device only stores schedule/time values as 15-minute "quarters"
  // since midnight (see time_to_quarters() in the integration's time.py) --
  // any other minute value gets silently floored on write. Round to the
  // NEAREST quarter here instead, so what you see in the field is what
  // actually gets stored, and 23:53 rounds up to 00:00 (next day) rather
  // than surprising you by rounding down to 23:45.
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  let snappedMin = Math.round(m / 15) * 15;
  let snappedHour = h;
  if (snappedMin === 60) {
    snappedMin = 0;
    snappedHour = (h + 1) % 24;
  }
  return `${String(snappedHour).padStart(2, "0")}:${String(snappedMin).padStart(2, "0")}`;
}

function decimalsOf(step) {
  const s = String(step ?? "1");
  const i = s.indexOf(".");
  return i === -1 ? 0 : s.length - i - 1;
}

function describeError(err) {
  // hass.callService() doesn't always reject with a plain Error -- a
  // failed websocket call can reject with a {code, message} result object,
  // or one nested under .error. Try the shapes actually seen in practice
  // before falling back to a raw dump, so the apply-bar never just shows
  // an unhelpful "[object Object]".
  if (!err) return "Unknown error";
  if (typeof err === "string") return err;
  if (err.message) return err.message;
  if (err.error) return describeError(err.error);
  if (err.code) return `${err.code}${err.message ? ": " + err.message : ""}`;
  try {
    const json = JSON.stringify(err);
    if (json && json !== "{}") return json;
  } catch (_e) {
    // fall through
  }
  return String(err);
}

// Device encoding of a program slot: register answer bytes 4/5 are the
// start/end in 15-minute "quarters" since midnight; 0x60 (96) = 24:00 and
// 0x80 (128) or above = unset.
const UNSET_QUARTER = 0x80;
const END_OF_DAY_QUARTER = 96;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function quartersToHHMM(q) {
  if (q == null || q >= UNSET_QUARTER) return "";
  return `${pad2(Math.floor(q / 4) % 24)}:${pad2((q % 4) * 15)}`;
}

function hhmmToQuarters(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 4 + Math.round(m / 15);
}

function parseRegisterHex(hex) {
  // Raw answer from thz.read_raw_register, e.g. "a10b1411343c":
  // checksum, 3 command bytes, then start and end.
  if (typeof hex !== "string" || hex.length < 12) return null;
  const start = parseInt(hex.slice(8, 10), 16);
  const end = parseInt(hex.slice(10, 12), 16);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { start, end };
}

class ThzScheduleCard extends HTMLElement {
  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");

    this._rawConfig = config;
    this._slots = Number.isInteger(config.slots) ? config.slots : 3;
    this._prefix = config.entity_id_prefix != null ? config.entity_id_prefix : "lwz403";
    this._template =
      config.entity_template || "time.{prefix}_program_{family}_{day}_{slot}_{part}";
    this._days = config.days || DAY_DEFS;
    this._fontSize = config.font_size || 14;
    this._userTitle = config.title || null;
    // Robustness options (see README).
    this._allowCreate = config.allow_create_slots === true;
    this._confirmClear = config.confirm_clear !== false;
    this._verifyOnApply = config.verify_on_apply !== false;
    this._readonlySetpoints = Array.isArray(config.readonly_setpoints)
      ? config.readonly_setpoints.map((k) => String(k).toLowerCase())
      : [];
    this._readonlyNote = config.readonly_note || "managed by an automation";

    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
    }

    this._pending = {}; // entity_id -> { kind: "time"|"number", value }
    this._applying = false;
    this._applyError = "";
    this._currentFamily = String(config.family || "hc1").toLowerCase();
    this._initFamily(this._currentFamily);
  }

  // (Re)computes every family-dependent entity mapping and rebuilds the DOM
  // for that family. Called on initial setConfig and whenever the in-card
  // dropdown switches families.
  _initFamily(family) {
    this._currentFamily = family;
    this._title = this._userTitle || FAMILY_TITLES[family] || "THZ Schedule";

    // ---- time fields: entity_id -> { day, slot, part } ----
    this._timeMeta = {};
    for (const d of this._days) {
      for (let s = 0; s < this._slots; s++) {
        for (const part of ["start", "end"]) {
          const id = this._entityIdFor(family, d.key, s, part);
          this._timeMeta[id] = { day: d.key, slot: s, part };
        }
      }
    }
    // Table reading order (day by day, slot by slot, start then end) --
    // used to auto-advance focus to "the next time field" after finishing one.
    this._timeFieldOrder = Object.keys(this._timeMeta);
    this._fieldWasComplete = {};

    // ---- setpoint fields ----
    // Config-level `entities` overrides only apply to the family named in
    // YAML; switching to a different family via the dropdown falls back to
    // the default naming for that family.
    const isConfiguredFamily = family === String(this._rawConfig.family || "hc1").toLowerCase();
    const setpointOverrides = isConfiguredFamily ? this._rawConfig.entities || {} : {};
    const setpointDefs = FAMILY_SETPOINTS[family] || [];
    this._setpoints = setpointDefs.map((def) => ({
      ...def,
      entityId:
        setpointOverrides[def.key] ||
        `number.${this._prefix ? this._prefix + "_" : ""}${slugify(def.base)}`,
    }));

    this._pending = {};
    this._applying = false;
    this._applyError = "";
    this._liveValues = {};
    this._numMeta = {};
    this._device = {}; // register_command -> { start, end } as read from the device
    this._deviceMsg = "";
    this._verifying = false;

    this._buildStaticDom();
    if (this._hass) this._syncAll();
  }

  _entityIdFor(family, day, slot, part) {
    return this._template
      .replaceAll("{prefix}", this._prefix)
      .replaceAll("{family}", family)
      .replaceAll("{day}", day)
      .replaceAll("{slot}", String(slot))
      .replaceAll("{part}", part);
  }

  set hass(hass) {
    this._hass = hass;
    this._syncAll();
  }

  getCardSize() {
    return 3 + this._days.length;
  }

  // ---- static DOM (rebuilt whenever the family changes) ----

  _buildStaticDom() {
    const { _slots: slots, _days: days, _fontSize: fontSize, _title: title } = this;

    let familyOptions = "";
    for (const fam of SWITCHABLE_FAMILIES) {
      familyOptions += `<option value="${fam}"${fam === this._currentFamily ? " selected" : ""}>${FAMILY_TITLES[fam]}</option>`;
    }
    // If configured with a family outside the switcher's list (e.g. hc2),
    // keep it selectable so the dropdown always reflects reality.
    if (!SWITCHABLE_FAMILIES.includes(this._currentFamily)) {
      familyOptions += `<option value="${this._currentFamily}" selected>${FAMILY_TITLES[this._currentFamily] || this._currentFamily}</option>`;
    }

    let setpointCells = "";
    for (const sp of this._setpoints) {
      setpointCells += `
        <div class="setpoint" data-entity="${sp.entityId}">
          <label>${sp.label}</label>
          <div class="setpoint-input-row">
            <input type="number" inputmode="decimal" data-entity="${sp.entityId}" data-kind="number"
                   aria-label="${sp.label}" />
            <span class="unit" data-unit="${sp.entityId}"></span>
          </div>
          <div class="live-note" data-entity-note="${sp.entityId}"></div>
        </div>`;
    }

    // headRow1 groups two columns per slot under "Slot N"; headRow2 labels
    // each of those two columns "Start"/"End". Both rows need the SAME
    // leading blank cell for the day-name column, or the Start/End labels
    // in row 2 end up shifted one column left of the data they describe.
    let headRow1 = `<th class="daycol"></th>`;
    let headRow2 = `<th class="daycol"></th>`;
    for (let s = 0; s < slots; s++) {
      headRow1 += `<th class="slothead" colspan="2">Slot ${s + 1}</th>`;
      headRow2 += `<th class="subhead">Start</th><th class="subhead">End</th>`;
    }

    let bodyRows = "";
    for (const d of days) {
      let cells = `<td class="daycol">${d.label}</td>`;
      for (let s = 0; s < slots; s++) {
        for (const part of ["start", "end"]) {
          const id = this._entityIdFor(this._currentFamily, d.key, s, part);
          cells += `
            <td class="timecell" data-entity="${id}">
              <div class="time-input-row">
                <input type="time" data-entity="${id}" data-kind="time" step="900"
                       aria-label="${d.label} slot ${s + 1} ${part}" />
                <button type="button" class="clear-btn" data-entity="${id}"
                        title="Clear to unset" aria-label="Clear ${d.label} slot ${s + 1} ${part}">✕</button>
              </div>
              <div class="live-note" data-entity-note="${id}"></div>
            </td>`;
        }
      }
      bodyRows += `<tr data-day="${d.key}">${cells}</tr>`;
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host { --sc-font-size: ${fontSize}px; }
        ha-card { padding: 16px 16px 10px; font-size: var(--sc-font-size); }
        .head {
          display: flex; align-items: center; justify-content: space-between;
          gap: 12px; flex-wrap: wrap; margin-bottom: 2px;
        }
        .head h1 { font-size: 1.25em; font-weight: 600; margin: 0; color: var(--primary-text-color); }
        .family-select {
          padding: 4px 8px; border-radius: 6px; font-size: 0.85em;
          border: 1px solid var(--divider-color); background: var(--card-background-color);
          color: var(--primary-text-color); font-family: inherit;
        }
        .hint {
          font-size: 0.85em; color: var(--secondary-text-color); margin: 6px 0 10px;
          line-height: 1.4;
        }
        .missing-banner {
          background: color-mix(in srgb, var(--warning-color, #ff9800) 15%, transparent);
          border: 1px solid var(--warning-color, #ff9800);
          color: var(--primary-text-color);
          border-radius: 6px; padding: 8px 10px; font-size: 0.85em; margin-bottom: 10px;
          line-height: 1.4;
        }
        .device-bar {
          display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
          margin-bottom: 10px; font-size: 0.85em; color: var(--secondary-text-color);
        }
        .device-bar button {
          padding: 4px 10px; border-radius: 6px; font-size: 0.95em; cursor: pointer;
          border: 1px solid var(--divider-color); background: transparent;
          color: var(--primary-text-color); font-family: inherit;
        }
        .device-bar button:disabled { opacity: 0.5; cursor: not-allowed; }
        .live-note.differs { color: var(--warning-color, #ff9800); }
        .setpoints {
          display: flex; gap: 18px; flex-wrap: wrap; margin-bottom: 14px;
          padding-bottom: 12px; border-bottom: 1px solid var(--divider-color);
        }
        .setpoint label {
          display: block; font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.03em;
          color: var(--secondary-text-color); margin-bottom: 3px;
        }
        .setpoint-input-row { display: flex; align-items: baseline; gap: 5px; }
        .setpoint .unit { font-size: 0.85em; color: var(--secondary-text-color); }
        .setpoint input[type="number"] {
          width: 4.5em; padding: 4px 6px; border-radius: 4px;
          border: 1px solid var(--divider-color); background: var(--card-background-color);
          color: var(--primary-text-color); font-family: inherit; font-size: 1em;
          font-variant-numeric: tabular-nums;
        }
        .grid-wrap { overflow-x: auto; }
        table.sched { border-collapse: collapse; width: 100%; min-width: 560px; }
        table.sched th, table.sched td { padding: 4px 6px; text-align: center; }
        th.daycol { text-align: left; }
        td.daycol {
          text-align: left; font-weight: 600; color: var(--primary-text-color);
          white-space: nowrap;
        }
        th.slothead {
          border-bottom: 1px solid var(--divider-color); color: var(--primary-text-color);
          font-size: 0.9em; border-left: 2px solid var(--divider-color);
        }
        th.subhead {
          color: var(--secondary-text-color); font-weight: 400; font-size: 0.75em;
          text-transform: uppercase; letter-spacing: 0.03em;
          border-bottom: 1px solid var(--divider-color);
        }
        table.sched th.slothead:first-of-type,
        table.sched td.timecell:nth-child(2) { border-left: none; }
        td.timecell[data-entity]:nth-of-type(odd) { border-left: 2px solid var(--divider-color); }
        tr[data-day] td.timecell:first-of-type { border-left: 2px solid var(--divider-color); }
        input[type="time"], input[type="number"] {
          font-variant-numeric: tabular-nums;
        }
        input[type="time"] {
          width: 5.5em; padding: 3px 4px; border-radius: 4px;
          border: 1px solid var(--divider-color); background: var(--card-background-color);
          color: var(--primary-text-color); font-family: inherit; font-size: 0.95em;
        }
        input[type="time"]:focus, input[type="number"]:focus {
          outline: 2px solid var(--primary-color, #03a9f4); outline-offset: -1px;
        }
        input.dirty { border-color: var(--primary-color, #03a9f4); border-width: 2px; }
        input:disabled {
          opacity: 0.45; background: var(--divider-color); cursor: not-allowed;
        }
        .time-input-row { display: flex; align-items: center; justify-content: center; gap: 3px; }
        .clear-btn {
          padding: 1px 5px; font-size: 0.75em; line-height: 1.4; border-radius: 4px;
          border: 1px solid var(--divider-color); background: transparent;
          color: var(--secondary-text-color); cursor: pointer; font-family: inherit;
        }
        .clear-btn:hover:not(:disabled) {
          color: var(--error-color, #db4437); border-color: var(--error-color, #db4437);
        }
        .clear-btn:disabled { opacity: 0.3; cursor: not-allowed; }
        .clear-btn.dirty { border-color: var(--primary-color, #03a9f4); border-width: 2px; }
        .live-note {
          font-size: 0.7em; color: var(--secondary-text-color); min-height: 1.1em;
          font-variant-numeric: tabular-nums;
        }
        .apply-bar {
          display: none; align-items: center; gap: 10px; flex-wrap: wrap;
          margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--divider-color);
        }
        .apply-bar .msg { flex: 1; min-width: 180px; font-size: 0.9em; color: var(--secondary-text-color); }
        .apply-bar .msg b { color: var(--primary-text-color); }
        .apply-bar .error { color: var(--error-color, #db4437); font-size: 0.85em; flex-basis: 100%; }
        .apply-bar button {
          padding: 6px 14px; border-radius: 6px; font-size: 0.9em; cursor: pointer;
          border: 1px solid var(--divider-color);
        }
        .btn-discard { background: transparent; border-color: var(--divider-color); color: var(--primary-text-color); }
        .btn-apply {
          background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff);
          border-color: transparent; font-weight: 600;
        }
        .btn-apply:disabled { opacity: 0.6; cursor: not-allowed; }
      </style>
      <ha-card>
        <div class="head">
          <h1>${title}</h1>
          <select class="family-select" aria-label="Program family">${familyOptions}</select>
        </div>
        <div class="hint">
          Each slot is a <b>comfort</b> window; time outside every slot falls back to
          <b>setback</b> automatically, using the Night setpoint below. Set a start time
          later than its end time (e.g. 20:00&nbsp;&rarr;&nbsp;02:00) to span midnight --
          supported natively by the device. Typing a value only stages the change; click
          Apply to send it. Use the <b>✕</b> next to a time field to clear that whole
          slot (both Start and End) back to "unset" instead of typing a time. The device
          only stores 15-minute steps, so a typed time snaps to the nearest quarter-hour;
          finishing one field jumps you straight into the next.
        </div>
        <div class="missing-banner" style="display:none;"></div>
        <div class="device-bar">
          <button type="button" class="btn-read" title="Read every slot of this schedule straight from the heat pump">Read from device</button>
          <span class="device-msg"></span>
        </div>
        <div class="setpoints">${setpointCells}</div>
        <div class="grid-wrap">
          <table class="sched">
            <thead>
              <tr>${headRow1}</tr>
              <tr>${headRow2}</tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
        <div class="apply-bar">
          <span class="msg"></span>
          <span class="error"></span>
          <button class="btn-discard">Discard</button>
          <button class="btn-apply">Apply</button>
        </div>
      </ha-card>
    `;

    // Build a unified field registry covering both time cells and setpoints.
    this._fields = {};
    for (const id of Object.keys(this._timeMeta)) {
      this._fields[id] = { kind: "time" };
    }
    for (const sp of this._setpoints) {
      this._fields[sp.entityId] = { kind: "number" };
    }

    this._inputs = {};
    this._liveNotes = {};
    this._unitEls = {};
    this._clearBtns = {};
    for (const id of Object.keys(this._fields)) {
      this._inputs[id] = this.shadowRoot.querySelector(`input[data-entity="${id}"]`);
      this._liveNotes[id] = this.shadowRoot.querySelector(`[data-entity-note="${id}"]`);
      this._inputs[id].addEventListener("input", (ev) => this._onFieldInput(id, ev));
    }
    for (const id of Object.keys(this._timeMeta)) {
      const btn = this.shadowRoot.querySelector(`.clear-btn[data-entity="${id}"]`);
      this._clearBtns[id] = btn;
      btn.addEventListener("click", () => this._onClearClick(id));
    }
    for (const sp of this._setpoints) {
      this._unitEls[sp.entityId] = this.shadowRoot.querySelector(`[data-unit="${sp.entityId}"]`);
    }

    this._missingBanner = this.shadowRoot.querySelector(".missing-banner");
    this._applyBar = this.shadowRoot.querySelector(".apply-bar");
    this._applyMsg = this.shadowRoot.querySelector(".apply-bar .msg");
    this._applyErrorEl = this.shadowRoot.querySelector(".apply-bar .error");
    this._applyBtn = this.shadowRoot.querySelector(".btn-apply");
    this.shadowRoot.querySelector(".btn-discard").addEventListener("click", () => this._onDiscard());
    this._applyBtn.addEventListener("click", () => this._onApply());
    this._familySelect = this.shadowRoot.querySelector(".family-select");
    this._familySelect.addEventListener("change", (ev) => this._onFamilyChange(ev.target.value));
    this._readBtn = this.shadowRoot.querySelector(".btn-read");
    this._deviceMsgEl = this.shadowRoot.querySelector(".device-msg");
    this._readBtn.addEventListener("click", () => this._onReadDevice());
  }

  // ---- family switching ----

  _onFamilyChange(newFamily) {
    if (Object.keys(this._pending).length > 0) {
      // Don't silently discard in-progress edits -- send the dropdown back
      // to the family that's actually showing, and explain why.
      this._familySelect.value = this._currentFamily;
      this._applyError = "Apply or Discard your pending changes before switching schedules.";
      this._syncApplyBar();
      return;
    }
    this._initFamily(newFamily);
  }

  // ---- hass -> DOM sync ----

  _syncAll() {
    if (!this._hass || !this.shadowRoot) return;

    let missing = 0;
    const total = Object.keys(this._fields).length;

    for (const [id, meta] of Object.entries(this._fields)) {
      const stateObj = this._hass.states[id];
      const input = this._inputs[id];
      const pending = this._pending[id];

      if (!stateObj) {
        missing++;
        input.disabled = true;
        input.title = `${id} was not found. It may be disabled -- set "Entity visibility" ` +
          `to Extended or All in the integration's options, then enable it under ` +
          `Settings → Devices & services → Entities.`;
        this._liveValues[id] = "";
        if (!pending) input.value = "";
        if (this._clearBtns[id]) this._clearBtns[id].disabled = true;
        if (meta.kind === "time") this._fieldWasComplete[id] = false;
        continue;
      }
      input.disabled = false;
      input.title = "";
      if (this._clearBtns[id]) this._clearBtns[id].disabled = false;

      let live;
      if (meta.kind === "time") {
        const dev = this._deviceSlot(id);
        live = dev ? dev.display : fmtTimeState(stateObj);
      } else {
        const min = stateObj.attributes.min;
        const max = stateObj.attributes.max;
        const step = stateObj.attributes.step ?? 1;
        const unit = (stateObj.attributes.unit_of_measurement || "").trim();
        this._numMeta[id] = { min, max, step, unit };
        if (this._unitEls[id]) this._unitEls[id].textContent = unit;
        input.step = step;
        if (min != null) input.min = min;
        if (max != null) input.max = max;
        const num = Number(stateObj.state);
        live = Number.isFinite(num) ? num.toFixed(decimalsOf(step)) : "";
      }

      this._liveValues[id] = live;
      if (!pending) {
        input.value = live;
        input.classList.remove("dirty");
        this._liveNotes[id].textContent = "";
        if (this._clearBtns[id]) this._clearBtns[id].classList.remove("dirty");
      } else {
        input.classList.add("dirty");
        this._liveNotes[id].textContent = live ? `was ${live}` : "was unset";
        if (this._clearBtns[id]) {
          this._clearBtns[id].classList.toggle("dirty", pending.kind === "time-clear");
        }
      }
      if (meta.kind === "time") {
        // Keeps the auto-advance-on-completion logic in _onFieldInput
        // accurate about whether the field was already showing a complete
        // time before the user's latest keystroke.
        this._fieldWasComplete[id] = input.value !== "";
      }
      this._applyFieldConstraints(id, meta, stateObj, pending);
    }

    if (missing > 0) {
      this._missingBanner.style.display = "block";
      this._missingBanner.textContent =
        `${missing} of ${total} entities for "${this._currentFamily}" were not found. ` +
        `They're likely disabled by default -- set "Entity visibility" to Extended or All in the ` +
        `lwz-thz-403 integration's options, then enable the remaining ones under ` +
        `Settings → Devices & services → Entities (search "program_${this._currentFamily}" or the ` +
        `family's setpoint names).`;
    } else {
      this._missingBanner.style.display = "none";
    }

    this._syncApplyBar();
  }

  // ---- editing ----

  _onFieldInput(id, ev) {
    const kind = this._fields[id].kind;
    let value = ev.target.value; // "" or "HH:MM" (time) / numeric string (number)

    // A native <input type="time">'s value is only ever "" (incomplete) or
    // a fully-specified "HH:MM" -- never a partial one -- so this exactly
    // captures "did the user just finish typing this field" vs. "did they
    // just clear/start over". Used below to auto-advance focus once, right
    // when the field transitions from incomplete to complete, rather than
    // on every keystroke of an already-complete field (which would yank
    // focus away while someone is just correcting a value).
    const wasComplete = kind === "time" ? !!this._fieldWasComplete[id] : false;
    const isComplete = value !== "";
    if (kind === "time") this._fieldWasComplete[id] = isComplete;

    if (kind === "time" && value !== "") {
      // The device only stores 15-minute increments -- snap here so what's
      // displayed always matches what Apply will actually send/store.
      const snapped = snapToQuarterHour(value);
      if (snapped !== value) {
        value = snapped;
        ev.target.value = snapped;
      }
    }

    if (value === this._liveValues[id]) {
      delete this._pending[id];
      ev.target.classList.remove("dirty");
      this._liveNotes[id].textContent = "";
    } else {
      // Typing (even blank) always stages a normal "time"/"number" edit;
      // it overrides any previously-staged Clear action for this field.
      this._pending[id] = { kind, value };
      ev.target.classList.add("dirty");
      this._liveNotes[id].textContent = this._liveValues[id] ? `was ${this._liveValues[id]}` : "was unset";
    }
    if (this._clearBtns[id]) {
      this._clearBtns[id].classList.toggle("dirty", this._pending[id]?.kind === "time-clear");
    }
    this._syncApplyBar();

    if (kind === "time" && !wasComplete && isComplete) {
      this._focusNextTimeField(id);
    }
  }

  // Moves focus to the next time field in table reading order (this
  // slot's other half, then the next slot, then the next day), skipping
  // any disabled/missing ones, so filling in a whole week doesn't require
  // clicking into every field by hand. Only fires the moment a field goes
  // from incomplete to complete (see _onFieldInput), never while editing
  // an already-complete one.
  _focusNextTimeField(id) {
    const order = this._timeFieldOrder;
    const idx = order.indexOf(id);
    if (idx === -1) return;
    for (let i = idx + 1; i < order.length; i++) {
      const nextInput = this._inputs[order[i]];
      if (nextInput && !nextInput.disabled) {
        nextInput.focus();
        return;
      }
    }
  }

  // Stages an explicit "clear this field to the device's unset state"
  // edit, distinct from a normal typed value -- see _onApply for how the
  // two are sent differently (thz.clear_value vs time.set_value).
  //
  // A slot only makes sense as a Start+End pair -- an "unset" start with a
  // real end (or vice versa) doesn't describe anything meaningful -- so
  // clicking Clear on either half stages clearing BOTH halves of that same
  // slot together. If the other half's entity happens to be missing (not
  // found in hass.states), only the clicked field is staged.
  _onClearClick(id) {
    if (this._inputs[id].disabled) return;
    if (this._confirmClear) {
      const msg = this._canCreate()
        ? `Clear ${this._label(id, false)} to "unset"?`
        : `Clear ${this._label(id, false)} to "unset"?\n\n` +
          "On the firmware tested, an unset slot could NOT be created again from Home " +
          "Assistant -- only on the heat pump's own panel. The clear itself may also be " +
          "refused half-way (Start and End are written separately). Clear it anyway?";
      if (!window.confirm(msg)) return;
    }

    const meta = this._timeMeta[id];
    const otherPart = meta.part === "start" ? "end" : "start";
    const pairId = this._entityIdFor(this._currentFamily, meta.day, meta.slot, otherPart);

    const ids = [id];
    if (this._inputs[pairId] && !this._inputs[pairId].disabled) {
      ids.push(pairId);
    }

    for (const fid of ids) {
      this._pending[fid] = { kind: "time-clear", value: "" };
      this._inputs[fid].value = "";
      this._inputs[fid].classList.add("dirty");
      if (this._clearBtns[fid]) this._clearBtns[fid].classList.add("dirty");
      this._liveNotes[fid].textContent = this._liveValues[fid] ? `was ${this._liveValues[fid]}` : "was unset";
      // The field is now blank -- record that so a subsequent retyped
      // value is correctly seen as an incomplete->complete transition by
      // _onFieldInput's auto-advance logic, instead of a stale "already
      // complete" from before the Clear.
      this._fieldWasComplete[fid] = false;
    }
    this._syncApplyBar();
  }

  _syncApplyBar() {
    if (this._deviceMsgEl) {
      this._deviceMsgEl.textContent = this._deviceMsg || "";
      this._readBtn.disabled = this._verifying || this._applying;
    }
    const keys = Object.keys(this._pending);
    if (keys.length === 0 && !this._applying) {
      this._applyBar.style.display = "none";
      this._applyErrorEl.textContent = "";
      return;
    }
    this._applyBar.style.display = "flex";
    this._applyMsg.innerHTML = this._applying
      ? "Applying&hellip;"
      : `<b>${keys.length}</b> field${keys.length === 1 ? "" : "s"} changed, not yet sent to the device.`;
    this._applyBtn.disabled = this._applying || keys.length === 0;
    this._applyErrorEl.textContent = this._applyError || "";
  }

  _onDiscard() {
    for (const id of Object.keys(this._pending)) {
      this._inputs[id].value = this._liveValues[id] || "";
      this._inputs[id].classList.remove("dirty");
      this._liveNotes[id].textContent = "";
      if (this._clearBtns[id]) this._clearBtns[id].classList.remove("dirty");
    }
    this._pending = {};
    this._applyError = "";
    this._syncApplyBar();
  }

  async _onApply() {
    const entries = Object.entries(this._pending);
    if (entries.length === 0) return;

    const blankTimes = entries.filter(([, v]) => v.kind === "time" && v.value === "");
    if (blankTimes.length > 0) {
      this._applyError =
        "A time field was left blank. Use the “✕” Clear button next to it to unset " +
        "that slot, or type a real time.";
      this._syncApplyBar();
      return;
    }
    const blankNums = entries.filter(([, v]) => v.kind === "number" && v.value === "");
    if (blankNums.length > 0) {
      this._applyError = "Enter a value for every changed setpoint before applying.";
      this._syncApplyBar();
      return;
    }

    this._applying = true;
    this._applyError = "";
    this._syncApplyBar();

    // Registers touched by this Apply (schedule slots only).
    const touchedRegs = [];
    for (const [id, v] of entries) {
      if (v.kind === "number") continue;
      const r = this._registerFor(id);
      if (r && !touchedRegs.includes(r)) touchedRegs.push(r);
    }

    // Pre-check: re-read every slot about to be written straight from the
    // device, so a stale entity can't hide that the slot is actually unset.
    if (this._verifyOnApply && touchedRegs.length) {
      for (const r of touchedRegs) {
        try {
          this._device[r] = await this._readRegister(r);
        } catch (_e) {
          // Not fatal: the write itself will report a real problem.
        }
      }
      if (!this._canCreate()) {
        const blocked = entries.filter(([id, v]) => v.kind === "time" && this._slotIsUnset(id));
        if (blocked.length) {
          this._applying = false;
          this._applyError =
            `${blocked.map(([id]) => this._label(id)).join(", ")}: this slot is unset on the device. ` +
            "The device refused writes into unset slots on the firmware tested (Start and End are " +
            "written separately, which leaves a half-set slot) -- create it on the heat pump's " +
            "panel, then edit it here (or set allow_create_slots: true to try anyway).";
          this._syncAll();
          return;
        }
      }
    }
    const written = [];

    // Sent one at a time, deliberately -- a schedule slot's Start and End
    // are two separate time.* entities that share one physical 4-byte
    // register on the device, and the integration's read-modify-write for
    // each one briefly releases its device lock between the read and the
    // write. Firing them concurrently (e.g. via Promise.all) lets two
    // writes to the same slot race on the wire, which surfaces as a
    // generic "unknown error" from the service call. Applying sequentially
    // keeps at most one device write in flight at any moment.
    let failure = null;

    // Preferred path: one thz.set_schedule_slot / thz.clear_schedule_slot
    // call per changed slot, so Start and End reach the device in a single
    // write and the slot never passes through a half-set state. Setpoints
    // (and every field, without these services) go through the per-field
    // loop below.
    let rest = entries;
    if (this._hasSlotService()) {
      rest = entries.filter(([, v]) => v.kind === "number");
      const slotKeys = [];
      for (const [id, v] of entries) {
        if (v.kind === "number") continue;
        const m = this._timeMeta[id];
        const key = `${m.day}|${m.slot}`;
        if (!slotKeys.includes(key)) slotKeys.push(key);
      }
      for (const key of slotKeys) {
        if (failure) break;
        const [day, slotStr] = key.split("|");
        const slot = Number(slotStr);
        const startId = this._entityIdFor(this._currentFamily, day, slot, "start");
        const endId = this._entityIdFor(this._currentFamily, day, slot, "end");
        const ps = this._pending[startId];
        const pe = this._pending[endId];
        const clearing = (ps && ps.kind === "time-clear") || (pe && pe.kind === "time-clear");
        const typing = (ps && ps.kind === "time") || (pe && pe.kind === "time");
        try {
          if (clearing && typing) {
            throw new Error("one half is staged to be cleared and the other to a time -- clear both or type both");
          }
          if (clearing) {
            await this._hass.callService("thz", "clear_schedule_slot", { entity_id: startId });
            written.push([startId, "time-clear", ""], [endId, "time-clear", ""]);
            this._markApplied(startId, "");
            this._markApplied(endId, "");
          } else {
            const start = ps ? ps.value : this._liveValues[startId];
            const end = pe ? pe.value : this._liveValues[endId];
            if (!start || !end) {
              throw new Error("a slot needs both a Start and an End time");
            }
            await this._hass.callService("thz", "set_schedule_slot", {
              entity_id: startId,
              start,
              end,
            });
            written.push([startId, "time", start], [endId, "time", end]);
            this._markApplied(startId, start);
            this._markApplied(endId, end);
          }
        } catch (err) {
          failure = `${this._label(startId, false)}: ${describeError(err)}`;
        }
      }
    }

    for (const [id, { kind, value }] of failure ? [] : rest) {
      try {
        let appliedValue = value;
        if (kind === "time") {
          await this._hass.callService("time", "set_value", { entity_id: id, time: value });
        } else if (kind === "time-clear") {
          // Home Assistant's time.set_value service can't represent "no
          // time" -- its schema requires a real value -- so clearing a
          // slot goes through the integration's own thz.clear_value
          // entity service instead, which writes the device's "unset"
          // sentinel directly.
          await this._hass.callService("thz", "clear_value", { entity_id: id });
          appliedValue = "";
        } else {
          const meta = this._numMeta[id] || {};
          let num = Number(value);
          if (meta.min != null) num = Math.max(Number(meta.min), num);
          if (meta.max != null) num = Math.min(Number(meta.max), num);
          await this._hass.callService("number", "set_value", { entity_id: id, value: num });
          appliedValue = num.toFixed(decimalsOf(meta.step));
        }
        // Optimistically reflect the write immediately rather than waiting
        // for the next poll to confirm it -- clear the pending edit and its
        // dirty styling, and show the (possibly clamped) applied value.
        written.push([id, kind, value]);
        delete this._pending[id];
        this._liveValues[id] = appliedValue;
        this._inputs[id].value = appliedValue;
        this._inputs[id].classList.remove("dirty");
        if (this._clearBtns[id]) this._clearBtns[id].classList.remove("dirty");
        this._liveNotes[id].textContent = "";
      } catch (err) {
        failure = `${id}: ${describeError(err)}`;
        break; // Stop here; this field and any not-yet-attempted ones stay pending.
      }
    }

    // Read-back: confirm the device really stored what was sent.
    if (this._verifyOnApply && touchedRegs.length) {
      const problems = [];
      for (const r of touchedRegs) {
        try {
          this._device[r] = await this._readRegister(r);
        } catch (_e) {
          problems.push(`${r}: read-back failed`);
        }
      }
      let checked = 0;
      for (const [id, kind, value] of written) {
        if (kind === "number") continue;
        const r = this._registerFor(id);
        const dev = r && this._device[r];
        if (!dev) continue;
        checked++;
        const part = this._timeMeta[id].part;
        const actual = part === "start" ? dev.start : dev.end;
        let ok;
        if (kind === "time-clear") {
          ok = actual >= UNSET_QUARTER;
        } else {
          const want = hhmmToQuarters(value);
          ok = actual === want || (part === "end" && want === 0 && actual === END_OF_DAY_QUARTER);
        }
        if (!ok) {
          const got = actual >= UNSET_QUARTER ? "unset" : actual === END_OF_DAY_QUARTER ? "24:00" : quartersToHHMM(actual);
          problems.push(`${this._label(id)}: device has ${got}, expected ${kind === "time-clear" ? "unset" : value}`);
        }
      }
      if (problems.length) {
        failure = (failure ? failure + " | " : "") + "Read-back mismatch -- " + problems.join("; ");
      } else if (checked) {
        this._deviceMsg = `Written and verified on the device (${checked} field${checked === 1 ? "" : "s"}).`;
      }
    }

    this._applying = false;
    this._applyError = failure || "";
    this._syncAll();
  }

  // ---- device access / helpers ----

  // thz.set_schedule_slot / thz.clear_schedule_slot write a whole slot in
  // one device write (newer thz integration versions).
  _hasSlotService() {
    const thz = this._hass && this._hass.services && this._hass.services.thz;
    return !!(thz && thz.set_schedule_slot && thz.clear_schedule_slot);
  }

  _canCreate() {
    return this._allowCreate || this._hasSlotService();
  }

  _markApplied(id, value) {
    delete this._pending[id];
    this._liveValues[id] = value;
    this._inputs[id].value = value;
    this._inputs[id].classList.remove("dirty");
    if (this._clearBtns[id]) this._clearBtns[id].classList.remove("dirty");
    this._liveNotes[id].textContent = "";
  }

  _label(id, withPart = true) {
    const m = this._timeMeta[id];
    if (!m) return id;
    const day = (this._days.find((d) => d.key === m.day) || {}).label || m.day;
    return `${day} slot ${m.slot + 1}${withPart ? " " + m.part : ""}`;
  }

  _pairId(id) {
    const m = this._timeMeta[id];
    return this._entityIdFor(this._currentFamily, m.day, m.slot, m.part === "start" ? "end" : "start");
  }

  _registerFor(id) {
    const st = this._hass && this._hass.states[id];
    return (st && st.attributes && st.attributes.register_command) || null;
  }

  // Device-read view of one time field, or null when this slot hasn't been
  // read from the device in this session. `display` is what the time input
  // can show (24:00 -> "00:00", unset -> ""); `label` is the true value.
  _deviceSlot(id) {
    const reg = this._registerFor(id);
    const dev = reg ? this._device[reg] : null;
    if (!dev) return null;
    const q = this._timeMeta[id].part === "start" ? dev.start : dev.end;
    const unset = dev.start >= UNSET_QUARTER && dev.end >= UNSET_QUARTER;
    if (q >= UNSET_QUARTER) return { display: "", label: "unset", unset };
    if (q === END_OF_DAY_QUARTER) return { display: "00:00", label: "24:00", unset };
    const hhmm = quartersToHHMM(q);
    return { display: hhmm, label: hhmm, unset };
  }

  _slotIsUnset(id) {
    const dev = this._deviceSlot(id);
    if (dev) return dev.unset;
    const st = this._hass.states[id];
    const pst = this._hass.states[this._pairId(id)];
    return !fmtTimeState(st) && !fmtTimeState(pst);
  }

  _applyFieldConstraints(id, meta, stateObj, pending) {
    const input = this._inputs[id];
    const note = this._liveNotes[id];
    note.classList.remove("differs");

    if (meta.kind === "number") {
      const sp = this._setpoints.find((x) => x.entityId === id);
      if (sp && this._readonlySetpoints.includes(sp.key)) {
        input.disabled = true;
        input.title = `Read-only in this card: ${this._readonlyNote}`;
        if (!pending) note.textContent = this._readonlyNote;
      }
      return;
    }

    const dev = this._deviceSlot(id);
    if (!pending && !this._canCreate() && this._slotIsUnset(id)) {
      input.disabled = true;
      if (this._clearBtns[id]) this._clearBtns[id].disabled = true;
      input.title =
        "This slot is unset. On the firmware tested the device refused writes into an unset " +
        "slot (Start and End are written separately, leaving a half-set slot) -- create it " +
        "on the heat pump's own panel, then edit it here -- or update the thz integration " +
        "to a version with thz.set_schedule_slot, which this card then uses to edit unset slots." +
        (dev ? "" : " If you just created it on the panel, press \u201cRead from device\u201d.");
      note.textContent = "unset";
      return;
    }

    if (!pending && dev) {
      const haVal = fmtTimeState(stateObj);
      if (dev.label === "24:00") {
        note.textContent = haVal === "00:00" ? "24:00" : `24:00 (HA: ${haVal || "unset"})`;
        if (haVal !== "00:00") note.classList.add("differs");
      } else if (haVal !== dev.display) {
        note.textContent = `HA shows ${haVal || "unset"}`;
        note.classList.add("differs");
      }
    }
  }

  async _readRegister(command) {
    const res = await this._hass.callWS({
      type: "call_service",
      domain: "thz",
      service: "read_raw_register",
      service_data: { command },
      return_response: true,
    });
    const parsed = parseRegisterHex(res && res.response && res.response.hex);
    if (!parsed) throw new Error(`Unexpected answer for register ${command}`);
    // thz posts every successful raw read as a persistent notification
    // (id thz_raw_<command>), even when the response is returned to the
    // caller. Dismiss ours so a device read doesn't leave one per register.
    const cmd = (res.response.command || command).toString();
    this._hass.callService("persistent_notification", "dismiss", { notification_id: `thz_raw_${cmd}` })
      .catch(() => {});
    return parsed;
  }

  _familyRegisters() {
    const regs = [];
    for (const id of Object.keys(this._timeMeta)) {
      const r = this._registerFor(id);
      if (r && !regs.includes(r)) regs.push(r);
    }
    return regs;
  }

  async _onReadDevice() {
    if (this._verifying || this._applying) return;
    const regs = this._familyRegisters();
    if (!regs.length) {
      this._deviceMsg =
        "The schedule entities carry no register_command attribute -- reading from the device " +
        "needs a recent lwz-thz-403 integration.";
      this._syncAll();
      return;
    }
    this._verifying = true;
    this._deviceMsg = `Reading ${regs.length} slots from the device\u2026`;
    this._syncApplyBar();
    let failed = 0;
    for (const r of regs) {
      // One at a time, like Apply: keeps a single request on the wire.
      try {
        this._device[r] = await this._readRegister(r);
      } catch (_e) {
        failed++;
      }
    }
    this._verifying = false;
    let differ = 0;
    for (const id of Object.keys(this._timeMeta)) {
      const dev = this._deviceSlot(id);
      const st = this._hass.states[id];
      if (dev && st && fmtTimeState(st) !== dev.display) differ++;
    }
    const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    this._deviceMsg =
      `Read from device at ${t}` +
      (failed ? `; ${failed} slot(s) could not be read` : "") +
      (differ
        ? ` -- ${differ} field(s) differ from Home Assistant; the device values are shown.`
        : " -- matches Home Assistant.");
    this._syncAll();
  }
}

customElements.define("thz-schedule-card", ThzScheduleCard);

// Register with the Lovelace card picker.
window.customCards = window.customCards || [];
window.customCards.push({
  type: "thz-schedule-card",
  name: "THZ Weekly Schedule",
  description: "Edit weekly comfort-window schedules and their Day/Night/Standby setpoints (HC1/HC2/DHW/Fan) for a Stiebel Eltron / Tecalor LWZ/THZ heat pump.",
});
