# /schedule
Create and manage recurring cycles of Discord Scheduled Events.

By default, this command requires the **Manage Events** permission. This can be changed in the integrations settings of the server.

## Subcommands
- **create** — define a cycle; opens a wizard to enter labels, optional descriptions, and optional banner images
- **manage** — browse the cycles and their upcoming events, and pause, resume, edit or delete them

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

- **Menu** — choose the bloc to display, once there are at least two of them
- **Title of the bloc** — click on it to change the label, the description or the banner
- **Add a bloc** — open the modal of a new bloc, added at the end
- **Summary** — check everything; for a new cycle, the settings and the start date can still be changed there
- **Create the current bloc** — in the summary of a new cycle, only when a bloc has already started (e.g., a cycle starting today at `00:00`). Off by default: the first event is then the next bloc. When on, the event of the current bloc starts one minute after the creation, and ends at the planned time
- **Remove the banner** — in the menu next to the buttons, when the displayed bloc has one
- **Delete this bloc** — remove the displayed bloc; in the same menu
- **Cancel** — leave without saving anything; in the same menu while a bloc is displayed, else a button

The cycle is only saved when you **Confirm** the summary. After that, the bot saves the cycle and immediately starts maintaining the future event buffer.

A wizard in progress is kept if the bot restarts. When the bot starts, the ones older than a day are deleted.

> [!IMPORTANT]
> You can use placeholders (`{{date}}`, `{{count}}`, `{{weather:short}}`, etc.) in labels and descriptions.
> See [Templates](user-guide/Templates.md) for the full list.

## Manage
> [!usage]
> **`/schedule manage (*id)`**
> - **`id`** — open the panel on a specific schedule ID, without the actions on all the cycles

The bot replies with a panel showing one cycle at a time, green when active and grey when paused. Use the menu to display another one. For each cycle you'll see:

- **Schedule ID** — the name of the cycle, to open it directly with the `id` option
- **Bloc duration** — interval between events
- **Event duration**
- **Start time** and time zone
- **Start date** (anchor)
- **Location** — channel or external text

Two sections are folded, click on them to see their content:

- **Blocs** — the event titles in this cycle, with the start of their description, and their banners when still available
- **Upcoming events** — next 5 scheduled occurrences

Members with the **Manage Events** permission can also use the actions of the panel. **Pause** / **Resume** and **Done**, which closes the panel, are buttons; the other ones are in the menu next to them:

- **Pause** / **Resume** — stop or restart the creation of events; the existing ones remain in Discord
- **Settings** — edit the timing and the location in a modal; the upcoming events are recreated if the bloc duration, the start time or the time zone changes
- **Edit blocs** — change the labels, descriptions and banners in the wizard, which starts from the existing blocs; the upcoming events are recreated once confirmed
- **Delete** — delete the cycle with its current and upcoming events, after a confirmation. If some of them can't be deleted (e.g., missing permission), the bot tells how many are left: delete them from Discord

Without `id`, and with at least two cycles, the menu also has actions on all of them at once:

- **Pause all** / **Resume all**
- **Delete all** — delete every cycle with its events, after a confirmation. The events that were not created by the bot are kept

![Panel of a cycle: settings, labels, banners, upcoming events, buttons and menu of the cycles](../_media/screenshots/example_display.png)

> [!example]
>
> ```bash
> /schedule create bloc:2d start_time:21:00 len:2h timezone:Europe/Paris location_elsewhere:Online
> /schedule manage
> /schedule manage id:my-cycle-123
> ```

[1]: Locales supported are french (fr), english (en), deutsch (de), spanish (es), japanese (ja), portuguese (pt), russian (ru) and chinese (zh). See [parse-duration locales](https://github.com/jkroso/parse-duration/tree/master/locale)