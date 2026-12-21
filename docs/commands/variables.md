
Manage placeholder templates used in event names and descriptions.

# Config
Configure a template. Run a subcommand with no options to display a panel with the settings and the current value of every template, where each one can be paused or resumed; pass one or more options to update the template.

## Date
Configure the `{{date}}` placeholder.

> [!usage]
> `/variables config date (format) (timezone) (cron) (start_date) (step) (compute_at_start)`
> - **`format`** — Luxon format token (e.g., `f`, `FF`, `yyyy-LL-dd HH:mm`). See [Luxon format tokens](https://moment.github.io/luxon/#/formatting?id=table-of-tokens)
> - **`timezone`** — IANA time zone (e.g., `Europe/Paris`)
> - **`cron`** — cron expression controlling when the date value advances
> - **`start_date`** — initial date value (must match the configured `format`)
> - **`step`** — duration to add on each cron tick (e.g., `1d`, `2h30m`)
> - **`compute_at_start`** — if `true`, the placeholder is evaluated when the event starts rather than when it is created

## Count
Configure the `{{count}}` placeholder.

> [!usage]
> `/variables config count (%start_number) (%step) (%decimal) (cron) (?compute_at_start)`
> - **`start_number`** — initial numeric value
> - **`step`** : delta per cron tick (positive or negative)
> - **`decimal`** — number of digits after the decimal point
> - **`cron`** — cron expression controlling when the counter advances
> - **`compute_at_start`** — if `true`, the placeholder is evaluated when the event starts

## Weather
Configure the `{{weather:*}}` placeholders.

> [!usage]
> `/variables config weather (location) (?compute_at_start) (cron) (mode)`
> - **`location`** — city name (e.g., `London`, `Paris, France`). Not used in random mode.
> - **`compute_at_start`** — if `true`, weather is computed when the event starts (default). If `false`, it is computed when the event is created.
> - **`cron`** — cron expression for automatic weather refresh (or a new random draw)
> - **`mode`** — `Real (API)` fetches the weather of `location`, `Random` draws an entry from the [random weather list](#random-weather)

Weather variants:
- `{{weather:emoji}}` — weather icon only (e.g., `☀️`, `🌧️`)
- `{{weather:short}}` — short description (e.g., `Sunny, 25°C`)
- `{{weather:long}}` — full description

# Random weather
Manage the list used when the weather `mode` is `Random`.

> [!usage]
> `/variables random_weather`

It opens a panel (only visible to you) where you can:
- **Add** an entry: emoji, short text, long text and weight (relative probability, 1 to 100)
- **Edit** or **delete** entries with the select menus
- **Import prefab**: copy the prefab list, in the server language, into your list (duplicates are skipped)
- **No repeat**: never draw the same weather twice in a row
- **Test**: show a random draw
- **Clear**: empty the whole list (nothing is drawn until you add entries or import the prefab list)
- **Done**: close the panel (every change is already saved)

If someone else changed the list while your panel was open, editing, deleting or clearing from it is refused and the panel is refreshed: check the list and do it again.

As long as you have not edited the list, the prefab list is used. Adding an entry first copies it. The list holds up to 25 entries.

When is the weather drawn?
- With a `cron`, a new weather is drawn on each tick and used everywhere until the next one. Before the first tick, the first draw is kept the same way.
- Without a `cron`, each event gets its own draw (the name and the description of one event share it), at creation or at start depending on `compute_at_start`.

# Switch
Pause or resume one or all template cron jobs.

> [!usage]
> `/variables switch (variable)`
> - **`variables`** — which template to toggle ; choose between `date`, `count`, `weather`, or `all` ; if omitted, the panel is shown

# Channel
Automatically rename channels or send messages whenever a template value changes.

> [!IMPORTANT]
> Channel templates use `§` delimiters (not `{{}}`).
> Supported channel placeholders: `§date§`, `§count§`, `§weather-emoji§`, `§weather-short§`, `§weather-long§`

## Rename
Rename a channel according to a template when the template value changes.

> [!usage]
> `/variables channel rename [channel] (text)`
> - **`channel`** — the channel to rename (any channel type)
> - **`text`** — template string to use (leave empty to remove the setting)

> [!warning]
> Maximum 5 channels can be configured for auto-renaming.

## Send
Send a message to a text channel when a template value changes.

> [!usage]
> `/variables channel send [channel] (text)`
> - **`channel`** — text channel to send to
> - **`text`** — template message to send (leave empty to remove the setting)

> [!IMPORTANT]
> Maximum 5 channels can be configured for auto-messages.

## channel display
Show the current channel template configuration.

> [!usage]
> `/variables channel display (type)`
> - **`type`** — `rename` or `send` ; if omitted, both are shown

> [!tip]
> For auto-renaming to work, also enable it with `/settings autorename_channel:true` (see [settings](settings.md)).

# compute_at_start
When `compute_at_start` is `true` on a template, the placeholder stays literal (e.g., `{{weather:long}}`) until the event becomes Active. At that point the bot resolves it and updates the event.

This also means you can create Discord events manually and include placeholders — they will be resolved when the event starts.

> [!example]
>
> ```
> /variables config date format:yyyy-LL-dd timezone:Europe/Paris step:1d
> /variables config count start_number:1 step:1 decimal:0 cron:0 0 * * *
> /variables config weather location:London compute_at_start:true
> ```