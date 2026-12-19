# Creating Your First Schedule
## Plan before you start
Decide:
- How many different event labels you need (`count`: 1–20)
- Interval between events (`bloc`: e.g., `2d`, `1w`)
- Start time of the first event (`start_time`: HH:MM, 24-hour)
- Event duration (`len`: e.g., `2h`)
- Location: a plain text string (`location_elsewhere`) or a Voice/Stage channel (`location_channel`)

## Run the create command
> [!example]
> `/schedule create`

*For more information, see [create](commands/schedule.md#create)).*

## Complete the wizard
A first modal asks for the settings: interval between events (e.g., `2d`), duration (e.g., `2h`), start time with its time zone (e.g., `21:00 Europe/Paris`), and a channel or another location.

![Settings modal: bloc duration, event duration, start time and time zone, channel or other location](../_media/screenshots/Wizard_settings.png)

Then click **Add a bloc**.

For each event of the cycle, a modal asks for:
- **Label** (required) — the event title; supports placeholders like `{{date}}` and `{{count}}`
- **Description** (optional) — event details; supports placeholders
- **Banner** (optional) — image file to upload (JPEG/PNG/GIF, minimum 800×320 px recommended)

![Modal of a bloc: label, description and banner](../_media/screenshots/Wizard_creation.png)

Example entries:

```
Label: 🎮 Game Night - Mario Kart Tournament
Description: Join us for an exciting Mario Kart competition!
```

For each modal: fill it in and click **Submit**. A message then shows the bloc: click **Add a bloc** for the following one, or **Edit** to correct it.

![Wizard message: current bloc, menu of the blocs and buttons](../_media/screenshots/Wizard_bloc.png)

After the last one, open the **Summary**, check it and click **Confirm**: the bot creates the cycle and begins generating future events.

![Summary of the cycle, with the settings, the labels and the banners](../_media/screenshots/Wizard_summary.png)

> [!TIP]
> If the first bloc has already started (e.g., a cycle starting today at `00:00`), its event is skipped by default. Click **Create the current bloc** in the summary to create it too.

## Verify
> [!usage]
> `/schedule manage`

Within a minute, events appear in Discord's Events section (Server name → Events).

![Panel of a cycle: settings, labels, banners, upcoming events, buttons and menu of the cycles](../_media/screenshots/example_display.png)
