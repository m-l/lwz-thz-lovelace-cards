# THZ Lovelace Cards

Two Home Assistant Lovelace cards for a Stiebel Eltron / Tecalor LWZ/THZ
heat pump managed by the
[`lwz-thz-403`](https://github.com/m-l/lwz-thz-403) integration:

- **Heating Curve Card** (`custom:thz-heating-curve-card`) — plots the live
  heating curve and lets you tune Gradient, Low End and Room Influence with
  immediate visual feedback.
- **Weekly Schedule Card** (`custom:thz-schedule-card`) — a 7-day grid for
  editing the HC1/HC2/DHW/Fan comfort-window schedules.
- **Schematic Card** (`custom:lwz-schematic-card`) — an animated system
  diagram (refrigerant loop, booster, heating and DHW pumps, DHW cylinder,
  solar, floor heating, house, optional fireplace) with live sensor values.

<img width="496" height="463" alt="image" src="https://github.com/user-attachments/assets/157f46fc-793f-470e-a749-5141c55cfe8b" />

## Installation

### HACS (recommended)

1. In Home Assistant, go to **HACS → ⋮ (top right) → Custom repositories**.
2. Add `https://github.com/m-l/lwz-thz-lovelace-cards`, category **Dashboard**.
3. Find **THZ Lovelace Cards** in HACS and install it.
4. HACS registers `thz-heating-curve-card.js` as a Lovelace resource for you. If it doesn't show up in the card picker, add it manually under **Settings → Dashboards → Resources**: URL `/hacsfiles/lwz-thz-lovelace-cards/thz-heating-curve-card.js`, type **JavaScript Module** — then hard-refresh your browser.
5. HACS downloads the whole repository, so `thz-schedule-card.js` lands alongside it automatically — it just isn't auto-registered, since a HACS "Dashboard" repo only auto-registers the one `filename` listed in `hacs.json`. Add it as a **second** resource yourself: **Settings → Dashboards → ⋮ → Resources → Add Resource**, URL `/hacsfiles/lwz-thz-lovelace-cards/thz-schedule-card.js`, type **JavaScript Module**.

### Manual

1. Copy whichever card(s) you want — `thz-heating-curve-card.js` and/or `thz-schedule-card.js` — into `config/www/` on your Home Assistant instance.
2. Add each as its own Lovelace resource: **Settings → Dashboards → ⋮ → Resources → Add Resource**, URL `/local/thz-heating-curve-card.js` and/or `/local/thz-schedule-card.js`, type **JavaScript Module**.
3. Hard-refresh your browser.

## Heating Curve Card

It reads the curve parameters and live sensor values directly from your
entities, draws both the raw and room-influence-corrected curves, marks
the current operating point, and shows how far the device's actual
heat-set-temp has drifted from what the curve predicts — so you can tune
Gradient, Low End and Room Influence with immediate visual feedback.

### Features

- Live SVG plot of the heating curve (with and without room-influence correction), computed with the same formula used by the FHEM `THZ` module (`function_heatSetTemp`).
- A working-point marker plotted from your actual current outside temperature and heat-set-temp, with a thin dotted line down to the outside-temp scale so it's easy to read off.
- Gridlines every 5°C of outside temperature, plus a horizontal gridline at each y-axis step, to make the plot easier to read at a glance.
- Hover the chart to get a crosshair: move your mouse to any outside temperature and see exactly what flow temperature the curve would request there.
- A stats row: outside temperature, what the curve predicts, what the device reports, and the delta between them (flagged once it drifts 1.5 K or more).
- Editable number fields for Gradient, Low End and Room Influence. Typing a value never touches the device by itself — it only redraws the chart: your current settings stay plotted (dimmed) for comparison, a brighter preview curve shows what the new values would do, and an **Apply** button appears to actually send the change. **Discard** clears the edit without sending anything.
- Configurable text size for readability on different screens — `font_size` for the card, `axis_font_size` for the chart's axis labels.

### Usage

```yaml
type: custom:thz-heating-curve-card
title: HC1 Heating Curve
```

Gradient, Low End and Room Influence are editable number fields (not
+/- buttons). Typing a value only updates the chart — your currently-applied
curve stays visible but dimmed, and a brighter preview curve shows what the
typed value would produce, so you can compare the two before committing to
anything. Nothing is sent to the device until you click **Apply**, which
shows up (along with a summary of exactly what's changing) as soon as any
field differs from its live value; **Discard** reverts every field to its
live value without sending anything. If the underlying `number.*` entity
has `min`/`max`/`step` set, the field uses those (and Apply clamps to
`min`/`max` if you typed something outside range); otherwise it falls back
to the `step:` config below.

Text is small by default to fit a lot of chart in a small card. Two
separate settings control it, because the chart's axis labels live inside
an SVG that scales with the card's width rather than with regular CSS
text — bumping `font_size` alone won't grow them:

- `font_size` (pixels, default 15): the card's title, legend, stats and the parameter fields.
- `axis_font_size` (default 11): the chart's axis tick labels. The chart's margins grow automatically as this increases, so bigger labels don't get clipped.

```yaml
type: custom:thz-heating-curve-card
title: HC1 Heating Curve
font_size: 18
axis_font_size: 14
```

The default entity mapping matches the entity IDs produced by the
`lwz-thz-403` integration's FHEM-style naming, so no further
configuration is needed for a standard HC1 setup. To override any of
them (for example to target HC2, or if you've renamed entities):

```yaml
type: custom:thz-heating-curve-card
title: HC2 Heating Curve
entities:
  gradient: number.lwz403_p13_gradient_hc2
  low_end: number.lwz403_p14_low_end_hc2
  room_influence: number.lwz403_p15_room_influence_hc2
  room_set: climate.lwz403_heating_circuit_2
  inside_temp: sensor.lwz403_inside_temp
  outside_temp: sensor.lwz403_outside_temp_filtered
  heat_set_temp: sensor.lwz403_heat_set_temp
```

| Key | Default entity | Notes |
|---|---|---|
| `gradient` | `number.lwz403_p13_gradient_hc1` | Curve slope (P13) |
| `low_end` | `number.lwz403_p14_low_end_hc1` | Parallel offset in K (P14) |
| `room_influence` | `number.lwz403_p15_room_influence_hc1` | % (P15) |
| `room_set` | `climate.lwz403_heating_circuit` | Reads `attributes.temperature` if a `climate.*` entity, else its raw state |
| `inside_temp` | `sensor.lwz403_inside_temp` | |
| `outside_temp` | `sensor.lwz403_outside_temp_filtered` | |
| `heat_set_temp` | `sensor.lwz403_heat_set_temp` | Device's own computed target, for the delta comparison |

## Weekly Schedule Card

`custom:thz-schedule-card` edits the weekly **comfort** time windows for one
program family — HC1 heating, HC2 heating, DHW hot water, or Fan
ventilation — as a 7-day grid, three slots per day (matching the device's
own three program slots) — plus the **Day**, **Night** and **Standby**
setpoints that a comfort/setback window actually switches between (room
temperature for HC1/HC2, DHW temperature for DHW, fan stage for Fan), shown
above the grid so you can see and change both halves of the schedule in one
place.

<img width="900" alt="Weekly Schedule Card: HC1 comfort windows for each weekday, with the Day, Night and Standby setpoints" src="images/schedule-card.png" />

### The model: comfort windows, not "setback windows"

The underlying registers (`programHC1_*`, `programDHW_*`, `programFan_*`,
...) each define a **comfort/day** window. Any time of day that isn't
covered by one of a day's (up to three) comfort windows falls back to
**setback** automatically — there is no separate "setback start/end"
entity to edit. So to get, say, a setback period of 22:00–06:00, you don't
enter that directly: you set a comfort window of 06:00–22:00 (or split
across two of the day's three slots) and let the device default the rest to
setback.

### Windows spanning midnight

A slot can cross midnight by setting its start time later than its end
time — e.g. 20:00 (start) → 02:00 (end) for a comfort window that runs
into the small hours. This is genuine, documented Stiebel Eltron firmware
behaviour (confirmed against the official operating manual: "Wenn Sie z.B.
für Montag eine Absenkzeit von 22:00 bis 6:00 einstellen, so beginnt die
Absenkung Montag um 22:00 und endet Dienstag um 6:00" — the device
explicitly interprets start > end as spanning into the next day), not a
workaround, so the card doesn't do anything special for it: just type the
times in either order.

### Individual weekdays vs. the Mo-Fr / Sa-So / Mo-So groups

This card only reads and writes the seven **individual weekday** registers
per slot (`..._Mo_0`, `..._Tu_0`, ... `..._So_0`, and `_1`/`_2`). The
`Mo-Fr`/`Sa-So`/`Mo-So` "group" registers live at their own addresses and
are best understood as **entry shortcuts of the device's own panel**, not
as part of the active program:

- The firmware runs the program from the **individual days**. This was
  already the working hypothesis of the FHEM `00_THZ` module's author, and
  it matched what was observed on an LWZ 403 SOL (firmware 4.39): the
  individual days changed the active setpoint, the group registers did not.
- When you enter a group on the **panel**, the panel copies it into the
  individual days, but only the slots whose value actually changed. A group
  slot that already held the same value (for example because it had been
  written over the service interface before) is **not** copied again; enter
  a different value, save, then the intended one.
- A group written **over the service interface** is stored, but nothing is
  copied to the days. FHEM's module handles this in software by writing
  the individual days itself when you set a group.

So: edit the days (this card), or use the panel's groups; don't rely on
the group entities in Home Assistant, which can show stale or misleading
values.

### Reading from the device, unset slots, and verification

The integration re-reads the program registers only periodically, so
right after an edit on the heat pump's panel the `time.*` entities can show
old values for a while. The card therefore talks to the device directly
where it matters (via `thz.read_raw_register` and each time entity's
`register_command` attribute):

- **Read from device** reads every slot of the shown family straight from
  the heat pump and shows the device values; fields where Home Assistant
  still shows something else get an orange "HA shows ..." note. An end time
  stored as 24:00 is shown as such (a time input can only display 00:00).
  Typing 00:00 as an **End** is safe: the `thz` integration encodes a
  schedule end of 00:00 as 96 (0x60 = 24:00, end of day), the same value
  FHEM's `time2quaters` and the device's own panel use; a **Start** of
  00:00 stays 0.
- **Apply** re-reads the affected slots first (so a stale entity can't hide
  that a slot is really unset) and reads them back afterwards; a mismatch is
  reported in the apply bar, success as "Written and verified".
- **Whole-slot writes.** With a `thz` integration that provides
  `thz.set_schedule_slot` and `thz.clear_schedule_slot`, Apply writes each
  changed slot's Start and End together in **one** device write (and clears
  both halves in one write). The card detects these services at runtime.
  Then unset slots are editable too: on an LWZ 403 SOL (firmware 4.39) a
  whole-slot write into an unset slot was accepted, while the per-field
  write below was refused. Typing only one half of an unset slot is
  rejected with "a slot needs both a Start and an End time".
- **Without those services, unset slots are locked** by default. On the LWZ 403 SOL tested, the
  device refused writes into an unset slot ("register cannot be written over
  this interface"). The likely reason is that the integration writes Start
  and End as two separate read-modify-writes, so the first write produces a
  half-set slot (time--unset) that the firmware rejects (the integration's
  schedule time entity writes "the start or end byte, keeping the other
  one"); FHEM always writes a slot as one `HH:MM--HH:MM` pair in a single
  message. Create new slots on the panel, then edit
  them here. Set `allow_create_slots: true` to try anyway (for example with
  other firmware or a future pair-write in the integration).
- **✕ (clear) asks for confirmation.** Without the whole-slot services a
  cleared slot may not be re-creatable from Home Assistant, and the clear
  itself passes through the same half-set state; with them the slot is
  cleared in one write.
- **Read-only setpoints**: if an automation manages some of the
  Day/Night/Standby setpoints, list them in `readonly_setpoints` so they
  can't be changed here only to be overwritten later.

```yaml
type: custom:thz-schedule-card
family: hc1
readonly_setpoints: [day, night]
readonly_note: managed by the G12w heating automations
```

### Prerequisites

The schedule grid's entities (every `program*` register, in all four
families) are hidden by default by the `lwz-thz-403` integration (its
"Entity visibility" option defaults to hiding schedule/program entities to
avoid cluttering a first-time setup). The three setpoint entities are
usually visible by default too — **except for HC2**, which the integration
treats as an advanced/HC2 entity and hides the same way. Before this card
can see everything it needs:

1. In the integration's options, set **Entity visibility** to **All** — the
   schedule grid itself needs this tier specifically; **Extended** only
   unhides advanced/HC2 entities (including the HC2 setpoints) and still
   hides every `program*` schedule entity.
2. Under **Settings → Devices & services → Entities**, search for
   `program_<family>` (e.g. `program_hc1`) and, for HC2, `hc2`, and enable
   any that are still disabled — changing the option above only affects
   entities created *after* the change, not ones already in the registry.

The card itself flags any entity it can't find with a banner naming the
setting above, so you don't have to guess why a field looks greyed out.

### Usage

```yaml
type: custom:thz-schedule-card
title: HC1 Heating Schedule
family: hc1
```

`family` just sets which program group the card *opens* on — `hc1`
(default), `hc2`, `dhw`, or `fan`. A dropdown in the card's own header lets
you switch between HC1/DHW/Fan afterwards without touching the dashboard
YAML (HC2 isn't in that dropdown, matching the integration's own default
scope, but `family: hc2` still works if you set it directly). If you have
pending, un-applied edits, switching is blocked with an explanation instead
of silently discarding them — apply or discard first.

Typing a time or a setpoint only stages the change (the field outlines and
a small "was ..." note appears below it) — nothing is sent until you click
**Apply**, which lists how many fields changed across both the schedule
grid and the setpoints row; **Discard** reverts everything back to the live
values. A setpoint typed outside its entity's `min`/`max` is clamped when
you click Apply, same as the heating curve card.

The device only stores schedule times in 15-minute steps — as soon as you
finish typing a time, it snaps to the nearest quarter-hour (e.g. 14:37
becomes 14:30, 14:38 becomes 14:45) so the field always shows what will
actually be sent, not something the device would silently round away.
Finishing one field also moves focus straight into the next one in reading
order — the other half of the same slot, then the next slot, then the next
day — skipping any disabled ones, so filling in a whole week doesn't need
a mouse click between every field. Editing a field you've already filled
in doesn't jump you away from it — only finishing a *fresh* field does.

Apply sends changed fields to the device **one at a time**, not all at
once — deliberately. A slot's Start and End are two separate `time.*`
entities that share one physical register on the device, and the
integration's read-modify-write for each one briefly releases its device
lock between the read and the write step. Sending them sequentially keeps
at most one write to that shared register in flight at a moment, avoiding
a genuine (if narrow) risk of one write clobbering the other. Apply can
take a moment longer when several fields changed together as a result, but
each write completes before the next starts. If Apply does still fail
partway through, whatever was already written is cleared from the pending
list; only the failed field and anything after it in the batch stay
staged, so you don't lose those edits or have to redo the ones that
succeeded.

> If every write instantly failed with "Failed to perform the action
> time/set_value. unknown error" regardless of which field or how many —
> that wasn't this race at all. It was a bug in the `lwz-thz-403`
> integration itself (its `time` platform overrode the wrong method name,
> so every write fell through to Home Assistant's own unimplemented
> fallback before ever reaching the device). Fixed upstream; update the
> integration via HACS if you still see it.

```yaml
type: custom:thz-schedule-card
title: Ventilation Schedule
family: fan
```

```yaml
type: custom:thz-schedule-card
title: DHW Schedule
family: dhw
```

The default entity IDs follow the same FHEM-style naming as the heating
curve card, e.g. `time.lwz403_program_hc1_mo_0_start` for the schedule and
`number.lwz403_p01_room_temp_day_hc1` for the Day setpoint. If your setup
uses a different device alias than `lwz403`, override the prefix — it
applies to both the schedule and the setpoint entity IDs:

```yaml
type: custom:thz-schedule-card
title: HC1 Heating Schedule
family: hc1
entity_id_prefix: myalias
```

If your schedule entity IDs don't follow this pattern at all (for example,
you're on `entity_id_style: default` rather than `fhem`), override the
whole template — `{prefix}`, `{family}`, `{day}` (`mo`/`tu`/.../`so`),
`{slot}` (`0`/`1`/`2`) and `{part}` (`start`/`end`) are substituted in:

```yaml
type: custom:thz-schedule-card
title: HC1 Heating Schedule
family: hc1
entity_template: "time.{prefix}_program_{family}_{day}_{slot}_{part}"
```

The setpoint entity IDs aren't covered by `entity_template` (their names
don't follow the same `{family}`/`{day}`/`{slot}` shape as the schedule
registers) — override them individually with `entities` instead:

```yaml
type: custom:thz-schedule-card
title: HC1 Heating Schedule
family: hc1
entities:
  day: number.lwz403_p01_room_temp_day_hc1
  night: number.lwz403_p02_room_temp_night_hc1
  standby: number.lwz403_p03_room_temp_standby_hc1
```

| Key | Default | Notes |
|---|---|---|
| `family` | `hc1` | `hc1`, `hc2`, `dhw`, or `fan` |
| `slots` | `3` | Program slots per day (matches the device) |
| `entity_id_prefix` | `lwz403` | Device alias used in the default entity template and setpoint IDs |
| `entity_template` | `time.{prefix}_program_{family}_{day}_{slot}_{part}` | Full override for non-standard schedule entity IDs |
| `entities` | *(none)* | `{ day, night, standby }` overrides for the three setpoint entity IDs |
| `font_size` | `14` | Pixel font size for the card |
| `allow_create_slots` | `false` | Allow typing into unset slots without `thz.set_schedule_slot` (refused by the firmware tested); with that service they're always editable |
| `confirm_clear` | `true` | Ask before clearing a slot with ✕ |
| `verify_on_apply` | `true` | Re-read affected slots from the device before and after Apply |
| `readonly_setpoints` | `[]` | Setpoints shown read-only, any of `day`, `night`, `standby` |
| `readonly_note` | `managed by an automation` | Note shown under read-only setpoints |

### Clearing a slot to "unset"

Each time field has a small **✕** button next to it. Clicking it on either
the Start or the End of a slot stages clearing **the whole slot** — both
halves together, shown the same way as a typed change, sent only once you
click Apply — back to the device's own "unset" state, the same as clearing
it from the heat pump's own menu. A slot only means something as a
Start+End pair, so an "unset" start with a real end (or vice versa)
wouldn't describe anything — clicking ✕ once takes care of both. If the
other half's entity happens not to exist at all, only the one you clicked
is staged.

The card asks for confirmation first (`confirm_clear`): on the firmware
tested, an unset slot could not be created again from Home Assistant, and
the clear writes Start and End one after the other, so it can be refused
half-way. Prefer clearing on the panel. See *Reading from the device, unset
slots, and verification* above.

This goes through a dedicated `thz.clear_value` service rather than Home
Assistant's built-in `time.set_value`, since that service's schema
requires a real time value and has no way to express "no time set" at all.
`thz.clear_value` needs a recent enough `lwz-thz-403` integration version
(it's what provides the service); update the integration via HACS if
clicking ✕ fails with a "service not found" error.

Typing an actual time into one of the two fields afterwards overrides only
that field's staged Clear — the other half stays staged if you haven't
touched it. A field left blank by *typing* (rather than clicking ✕) is
still rejected with an error asking you to use the Clear button instead,
since a blank value is ambiguous about what you actually meant.

## Credit

Curve formula ported from the FHEM `00_THZ.pm` community module's
`function_heatSetTemp` / `THZ_PrintcurveSVG`. The comfort/setback and
midnight-crossing behaviour of the weekly schedule card is confirmed
against Stiebel Eltron's own LWZ operating manual.


## Schematic Card

An animated system diagram of an LWZ 303/403 SOL, laid out after the
function diagram in the installation manual (section 8.4): outside air,
evaporator, compressor, expansion valve, condenser, electric booster, then
the split into the circulation pump (heating flow to the floors) and the
cylinder primary pump (coil in the 200 l DHW cylinder), with the common
return passing the solar heat exchanger back to the condenser.

<img width="1440" alt="Schematic Card: compressor heating the floors, fireplace pump running, preheat tank, header items" src="images/schematic-card.png" />

Optional extras: solar collectors, a water-jacket fireplace that injects
into the floor flow through a thermostatic mixing valve, and a DHW preheat
tank on the cold-water line charged by the fireplace.

- Pipes are coloured by temperature (blue = cold, red = hot) and get a
  moving dash while they carry flow. Idle pipes are dimmed; pipes whose
  temperature isn't known right now (e.g. the floor circuit while only the
  DHW pump runs, because the flow/return sensors then describe the coil
  loop) are grey.
- Compressor and pumps spin while running, booster stages glow, flames
  flicker while the fireplace burns.
- Stats panel: live electric/thermal power and COP, today's heating and
  DHW energy with daily COP, and the heating-circuit target/actual
  (`heat_set_temp` / `heat_temp`). The actual value is the LWZ's controlled
  variable, a blend of flow and return weighted by P19 (flow proportion),
  not the flow temperature itself.
- Click any value, pump, booster stage or the compressor to open Home
  Assistant's standard more-info dialog (history, attributes, logbook).
- Built once and updated in place, so animations don't restart on every
  state change. Honours `prefers-reduced-motion`.

### Installation

HACS downloads `lwz-schematic-card.js` with the rest of the repository but
only auto-registers `thz-heating-curve-card.js`, so add this card as a
resource yourself:

1. **Settings → Dashboards → ⋮ (top right) → Resources → Add resource**
2. URL: `/local/community/lwz-thz-lovelace-cards/lwz-schematic-card.js`
   (`/hacsfiles/lwz-thz-lovelace-cards/...` points to the same file), type
   **JavaScript module**. Optionally append `?v=<anything>` and change it after
   each update so browsers fetch the new file (see below); HACS does this
   itself only for the resource it registered.
3. Hard-refresh the browser (Ctrl+Shift+R / Cmd+Shift+R).

#### Troubleshooting

- **"Configuration error – Custom element not found: lwz-schematic-card"**:
  the browser hasn't loaded the card's JavaScript. Usually the resource
  above was never added (HACS doesn't do it for this card). Check that it's
  listed under Resources and the URL is right, then hard-refresh.
- **Still the old version after a HACS update**: browsers and the companion
  app cache resources aggressively. Hard-refresh, or add/change a `?v=` value
  on the resource URL (any new value works) so every device refetches it. In the
  companion app, use **Settings → Companion app → Debugging → Reset frontend
  cache** and reopen the app.
- **Card is blank or values show `--`**: an entity in its config doesn't
  exist on your system. The `lwz403_*` defaults match the `lwz-thz-403`
  integration's FHEM-style names, while the house and fireplace keys are the
  author's own helpers, so override those under `entities:` (or set
  `fireplace: false`, `preheat_tank: false`).

### Usage

It's a wide drawing, so put it in its own view of type **Panel**. On a phone it keeps a readable size and scrolls sideways (see `min_width`):

```yaml
views:
  - title: Pompa ciepła
    path: lwz-schema
    type: panel
    cards:
      - type: custom:lwz-schematic-card
        title: LWZ 403 SOL
        preheat_tank: true
        house_labels:
          upper: Upstairs hall
          ground: Salon
        entities:
          upper: sensor.upstairs_hall_temperature
          ground: sensor.salon_temperature
```

### Options

| Option | Default | Meaning |
|---|---|---|
| `title` | `LWZ heat pump` (translated) | Card title |
| `solar` | `true` | Draw the collectors and solar heat exchanger |
| `fireplace` | `true` | Draw the fireplace, its mixing valve and the logs counter |
| `fire_mix_limit` | `42` | Temperature limit of the fireplace mixing valve, °C |
| `preheat_tank` | `false` | Draw the DHW preheat tank on the cold-water line (charged by the fireplace when `fireplace` is on). Without it, cold water goes straight into the cylinder |
| `preheat_volume` | `200` | Litres shown on the preheat tank; `null` for no label |
| `ventilation` | `true` | Draw the ventilation fan box |
| `min_width` | `960` | Minimum drawing width in px; narrower screens (phones) scroll sideways. `0` = always shrink to fit |
| `stale_minutes` | `25` | Mark the LWZ data as stale (orange warning) after this many minutes without an update |
| `status_chips` | `anomalies` | Header chips: only unusual states (summer, non-normal modes, EVU blocked, faults), or `all` |
| `mode_control` | `true` | Operating-mode dropdown in the header; changes `select.lwz403_p_op_mode` (standby, manual and emergency ask for confirmation) |
| `header_items` | none | Your own items in the header row (see below). When set, it replaces `mode_control`: list `type: op_mode` where you want the dropdown |
| `header_x` | `300` | Where the header row may start (drawing units, 0–1365); lower it if you list many items, raise it for a long title |
| `room_target` | none | Target for the indoor average: a number, an entity id, or a Jinja template (rendered live by Home Assistant). The average turns green inside the band, blue below, orange above |
| `room_band` | `0.2` | ± around `room_target` counted as on target |
| `house_labels.upper` / `.ground` | `Upstairs` / `Ground floor` (translated) | Labels of the two room sensors |
| `entities.<key>` | see the top of `lwz-schematic-card.js` | Override any entity; `null` leaves it blank (`--`) |

### Header items

The right side of the header holds the status chips and a row of items you
configure. Items are right-aligned and wrap to a second line if they don't
fit.

```yaml
type: custom:lwz-schematic-card
header_items:
  - type: op_mode                      # the operating-mode dropdown
  - entity: sensor.house_power         # value: icon, name and state; tap opens more-info
    name: House
    icon: mdi:lightning-bolt
  - type: button                       # button: highlighted while its entity is on
    entity: script.lwz_live_mode
    name: Live
    icon: mdi:play-speed
    tap_action: { action: toggle }     # the default for a button with an entity
  - type: button
    name: Refresh
    icon: mdi:reload
    tap_action:
      action: perform-action
      perform_action: script.lwz_refresh_all
      confirmation: true               # or { text: "..." }
```

| Item key | Meaning |
|---|---|
| `type` | `op_mode`, `button`, or omit for a value item |
| `entity` | Entity shown (value item) or whose on/off state lights the button |
| `name` | Label; a value item defaults to the entity's friendly name |
| `icon` | Any `mdi:` icon; none if omitted |
| `tap_action` | `more-info` (default for values), `toggle` (default for buttons with an entity), `perform-action` (`perform_action`, `data`, `target`), `navigate` (`navigation_path`), `url` (`url_path`), `none`; optional `confirmation` |
| `hold_action` | Same keys; default `more-info` |

Values use Home Assistant's own state formatting (units, number format,
translated states).

The card follows the Home Assistant user's language: Polish is built in, every other language falls back to English. Entity states shown as text (e.g. the DHW operating mode) are displayed as the integration reports them.

The `lwz403_*` entities are the defaults from the `thz` integration. Your
own sensors have no defaults, and each one is only drawn once you set it:

| Key | What it shows |
|---|---|
| `upper`, `ground` | Room temperatures upstairs and on the ground floor (labels: `house_labels`) |
| `feels` | Indoor average under the roof; coloured against `room_target` |
| `fire_water` | Water temperature at the fireplace jacket exit |
| `fire_burning`, `fire_hold` | Binary sensor and timer that mark the fire as burning |
| `fire_fan` | Switch of a fan blowing warm air from the fireplace |
| `logs_today`, `logs_fc` | Logs put in today and the day's forecast |
| `preheat` | Preheat tank temperature |

```yaml
entities:
  upper: sensor.upstairs_hall_temperature
  ground: sensor.living_room_temperature
  feels: sensor.indoor_average
```
