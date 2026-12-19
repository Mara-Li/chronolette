# /schedule
Create and manage recurring cycles of Discord Scheduled Events.

By default, this command requires the **Manage Events** permission. This can be changed in the integrations settings of the server.

## Subcommands
- **create** — define a cycle; opens a wizard to enter labels, optional descriptions, and optional banner images
- **list** — browse the cycles and their upcoming events, and pause, resume, edit or delete them
- **pause** — pause a cycle (stops creating new events; existing ones remain)
- **cancel** — delete a cycle and purge its future events (also deletes linked events on Discord when possible)
- **edit** — edit an existing cycle (see below)

## create
> [!usage]
> **`/schedule create (bloc) (start_time) (len) (location_elsewhere) (location_channel) (start_date) (timezone)`**

Just run `/schedule create`: a modal asks for the settings, then you add the blocs one by one.

Every option is optional, and prefills the settings. With `bloc`, `start_time`, `len` and a location, the modal is skipped:

- **`bloc`** — interval between starts (e.g., `2d`, `48h`). With a whole number of days, every event starts at the same time; otherwise the time follows the interval (e.g., every `3d 12h`: Monday 00:00, then Thursday 12:00)
- **`start_time`** — time in HH:MM format at which the first event starts (e.g., `21:00`)
- **`len`** — event duration (e.g., `2h`)
- **`location_elsewhere`** — plain text location for External events
- **`location_channel`** — a Voice or Stage channel
- **`start_date`** — first day for the cycle (defaults to today in the chosen time zone)
- **`timezone`** — IANA time zone name (e.g., `Europe/Paris`), defaults to the one of the [settings](settings.md)

> [!TIP]
> - Provide either a channel or another location — not both.
> - If a setting is invalid, your input is kept so you can fix it.
> - Durations support localized input (e.g., `2h`, `2 hours`, `2 heures`).[^1]

### Wizard
For each bloc (up to 20), a modal will prompt for:

- **Label** (**required**) — event title; placeholders are supported
- **Description** (*optional*) — event details; placeholders are supported
- **Banner** (*optional*) — image file to upload (PNG/JPEG/GIF, minimum 800×320 px recommended)

The wizard stays in a single message, that shows the current bloc:

- **Previous** / **Next** — browse the blocs
- **Edit** / **Delete this bloc** — change the displayed bloc
- **Add a bloc** — open the modal of a new bloc, added at the end
- **Summary** — check everything; for a new cycle, the settings and the start date can still be changed there
- **Create the current bloc** — in the summary of a new cycle, only when a bloc has already started (e.g., a cycle starting today at `00:00`). Off by default: the first event is then the next bloc. When on, the event of the current bloc starts one minute after the creation, and ends at the planned time
- **Cancel** — leave without saving anything

The cycle is only saved when you **Confirm** the summary. After that, the bot saves the cycle and immediately starts maintaining the future event buffer.

A wizard in progress is kept if the bot restarts. When the bot starts, the ones older than a day are deleted.

> [!IMPORTANT]
> You can use placeholders (`{{date}}`, `{{count}}`, `{{weather:short}}`, etc.) in labels and descriptions.
> See [Templates](user-guide/Templates.md) for the full list.

## List
> [!usage]
> **`/schedule list (*id)`**
> - **`id`** — open the panel on a specific schedule ID

The bot replies with a panel showing one cycle at a time, green when active and grey when paused. Use the menu or the **Previous** / **Next** buttons to browse the others. For each cycle you'll see:

- **Schedule ID** — used with pause/cancel/edit commands
- **Labels** — the event titles in this cycle, with the start of their description
- **Bloc duration** — interval between events
- **Event duration**
- **Start time** and time zone
- **Start date** (anchor)
- **Location** — channel or external text
- **Banners** — the images of the cycle, when still available
- **Upcoming events** — next 5 scheduled occurrences

Members with the **Manage Events** permission can also use the buttons of the panel:

- **Pause** / **Resume** — stop or restart the creation of events
- **Settings** — edit the timing and the location in a modal, like `/schedule edit config`
- **Edit blocs** — open the wizard, like `/schedule edit blocs`
- **Delete** — delete the cycle and its events, after a confirmation

![Panel of a cycle: settings, labels, banners, upcoming events and buttons](../_media/screenshots/example_display.png)

## Pause
> [!usage]
> **`/schedule pause [*id]`**
> - **`id`** — ID of the cycle to pause. Use `all` to pause everything.

Stops new events from being created. Existing events remain in Discord. To restart a paused cycle, use the **Resume** button of `/schedule list`.

## Cancel
> [!usage]
> **`/schedule cancel [*id]`**
> - **`id`** — ID of the cycle to cancel; use `all` to cancel every cycle

> [!WARNING]
> `all` also deletes the events of the server that were not created by the bot. A confirmation is asked first.

This permanently removes the cycle, with its current and upcoming events. If some of them can't be deleted (e.g., missing permission), the bot tells how many are left: delete them from Discord.

## Edit
### Config
Edit a cycle's timing and location. With only the `id`, a modal opens with the current settings; otherwise only the given options are changed. Future events are recreated automatically if the block interval, start time, or time zone changes.

> [!usage]
> **`/schedule edit config [*id] (bloc) (len) (start_time) (timezone) (location_elsewhere) (location_channel)`**
> - **`id`** — ID of the cycle to edit
> - **`bloc`** — new block interval
> - **`len`** — new event duration
> - **`start_time`** — new start time of the first event (HH:MM)
> - **`timezone`** — new IANA time zone
> - **`location_elsewhere`** — new plain text location
> - **`location_channel`** — new Voice or Stage channel

When `start_time`, `timezone`, or `bloc` changes, all future events are automatically deleted and recreated.

### Blocs
Edit labels, descriptions, and banners for a cycle via the wizard, which starts from the existing blocs. The future events are recreated once confirmed.

> [!usage]
> **`/schedule edit blocs [*id]`**
> - **`id`** — ID of the cycle to edit

> [!example]
>
> ```bash
> /schedule create bloc:2d start_time:21:00 len:2h timezone:Europe/Paris location_elsewhere:Online
> /schedule list
> /schedule pause id:my-cycle-123
> /schedule cancel id:my-cycle-123
> /schedule cancel id:all
> /schedule edit config id:my-cycle-123 start_time:20:00
> /schedule edit blocs id:my-cycle-123
> ```

[1]: Locales supported are french (fr), english (en), deutsch (de), spanish (es), japanese (ja), portuguese (pt), russian (ru) and chinese (zh). See [parse-duration locales](https://github.com/jkroso/parse-duration/tree/master/locale)